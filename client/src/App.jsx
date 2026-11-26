import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './lib/api.js';
import * as offline from './lib/offline.js';
import HomeView from './components/HomeView.jsx';
import SearchView from './components/SearchView.jsx';
import LibraryView from './components/LibraryView.jsx';
import DownloadsView from './components/DownloadsView.jsx';
import Composer from './components/Composer.jsx';
import Player from './components/Player.jsx';
import SettingsDialog from './components/SettingsDialog.jsx';
import { Icon, Spinner } from './components/Icons.jsx';
import { isYoutubeLink } from './lib/format.js';

const NAV = [
  { id: 'home', label: 'الرئيسية', icon: 'home' },
  { id: 'search', label: 'بحث', icon: 'search' },
  { id: 'library', label: 'مكتبتي', icon: 'library' },
  { id: 'downloads', label: 'التنزيلات', icon: 'download' },
];

const EMPTY_STATS = { count: 0, bytes: 0, favorites: 0, videos: 0, audios: 0, duration: 0 };

// أكبر من هذا الحد لا نحمّله في ذاكرة الهاتف: نتركه لمدير التنزيل في الجهاز.
const BLOB_LIMIT = 80 * 1024 * 1024;

const isIOSDevice = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

function deviceFileName(song) {
  const ext = song.ext || (song.kind === 'video' ? 'mp4' : 'm4a');
  const base = `${song.title || 'مقطع'} — ${song.artist || 'YouTube'}`
    .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${base || 'qassha'}.${ext}`;
}

async function readWithProgress(response, onProgress) {
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || typeof response.body.getReader !== 'function') return response.blob();
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (onProgress) onProgress(total ? Math.min(99, Math.round((received / total) * 100)) : null);
  }
  if (onProgress) onProgress(100);
  return new Blob(chunks, { type: response.headers.get('content-type') || 'application/octet-stream' });
}

function saveLink(href, name) {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export default function App() {
  const [config, setConfig] = useState(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState(null);
  const [settings, setSettings] = useState({ defaultQuality: 'audio', saveThumbnails: true });
  const [view, setView] = useState('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [composer, setComposer] = useState(null);
  const [player, setPlayer] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [songs, setSongs] = useState([]);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [savedIds, setSavedIds] = useState(new Set());
  const [authRequired, setAuthRequired] = useState(false);
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [installEvent, setInstallEvent] = useState(null);
  const [transfer, setTransfer] = useState(null);

  const toastTimer = useRef(null);
  const prevStates = useRef(new Map());
  const initialized = useRef(false);

  const notify = useCallback((message) => {
    clearTimeout(toastTimer.current);
    setToast({ message, id: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), 3600);
  }, []);

  const refreshLibrary = useCallback(async () => {
    try {
      const data = await api.library();
      setSongs(data.songs || []);
      setStats(data.stats || EMPTY_STATS);
      if (data.settings) setSettings(data.settings);
      const saved = await offline.collectSaved((data.songs || []).map((song) => song.id));
      setSavedIds(saved);
    } catch (error) {
      if (error.status === 401) setAuthRequired(true);
    }
  }, []);

  const applyJobs = useCallback(
    (list) => {
      let fresh = 0;
      for (const job of list) {
        const previous = prevStates.current.get(job.id);
        if (initialized.current && job.state === 'done' && previous !== 'done') fresh += 1;
        prevStates.current.set(job.id, job.state);
      }
      initialized.current = true;
      setJobs(list);
      if (fresh) {
        notify(fresh === 1 ? 'المقطع جاهز — نزّله الآن، فلن يبقى على الخادم' : `${fresh} مقاطع جاهزة — نزّلها الآن`);
        refreshLibrary();
      }
    },
    [notify, refreshLibrary],
  );

  useEffect(() => {
    let cancelled = false;
    let timer;

    const loop = async () => {
      try {
        const data = await api.jobs();
        if (cancelled) return;
        applyJobs(data.jobs || []);
        const busy = (data.jobs || []).some((job) => ['queued', 'downloading', 'processing'].includes(job.state));
        timer = setTimeout(loop, busy ? 1200 : 4000);
      } catch {
        if (!cancelled) timer = setTimeout(loop, 5000);
      }
    };

    loop();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [applyJobs]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await api.config();
        if (!alive) return;
        setConfig(data);
        if (data.settings) setSettings(data.settings);
        setAuthRequired(Boolean(data.authRequired));
        await refreshLibrary();
      } catch (error) {
        if (alive) setBootError(error.message);
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshLibrary]);

  useEffect(() => {
    const onPrompt = (event) => {
      event.preventDefault();
      setInstallEvent(event);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    document.body.style.overflow = composer || player || settingsOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [composer, player, settingsOpen]);

  const activeJobs = useMemo(
    () => jobs.filter((job) => ['queued', 'downloading', 'processing'].includes(job.state)).length,
    [jobs],
  );

  const openComposer = useCallback(
    (item, mode = 'trim') => {
      if (!item?.url) return;
      if (!isYoutubeLink(item.url)) {
        notify('روابط YouTube فقط');
        return;
      }
      setComposer({ item: { ...item, url: item.url.trim() }, mode });
    },
    [notify],
  );

  const goSearch = (query) => {
    if (query) setSearchQuery(query);
    setView('search');
  };

  const toggleFavorite = async (song) => {
    const next = !song.favorite;
    setSongs((list) => list.map((entry) => (entry.id === song.id ? { ...entry, favorite: next } : entry)));
    setPlayer((current) => (current && current.id === song.id ? { ...current, favorite: next } : current));
    try {
      const data = await api.patchSong(song.id, { favorite: next });
      setSongs((list) => list.map((entry) => (entry.id === song.id ? { ...entry, ...data.song } : entry)));
      const refreshed = await api.library();
      setStats(refreshed.stats || EMPTY_STATS);
    } catch (error) {
      notify(error.message);
      refreshLibrary();
    }
  };

  const removeSong = async (song) => {
    try {
      await api.deleteSong(song.id);
      await offline.remove(song.id).catch(() => {});
      setSavedIds((set) => {
        const next = new Set(set);
        next.delete(song.id);
        return next;
      });
      setSongs((list) => list.filter((entry) => entry.id !== song.id));
      notify('حُذف المقطع من مكتبتك');
      refreshLibrary();
    } catch (error) {
      notify(error.message);
    }
  };

  const install = async () => {
    if (!installEvent) return;
    installEvent.prompt();
    try {
      await installEvent.userChoice;
    } catch {}
    setInstallEvent(null);
  };

  /*
   * الحفظ على الجهاز: نُنزّل الملف إلى ذاكرة التطبيق ثم نحفظه باسمه الحقيقي،
   * حتى يسجّله نظام الهاتف في «التنزيلات/الملفات» بدل أن يفتحه داخل المتصفح.
   */
  const download = async (song) => {
    if (!song?.id) {
      notify('لا يمكن تنزيل هذا العنصر');
      return;
    }
    if (song.expired) {
      notify('الملف لم يبقَ على الخادم — أعد تجهيز المقطع أولًا');
      return;
    }
    if (transfer) {
      notify('انتظر — ننقل ملفًا آخر إلى جهازك');
      return;
    }

    // الرابط الموقّع يعمل حتى لو فتحه المتصفح/مدير التنزيل بلا كوكي.
    const href = song.downloadUrl || `/api/file/${song.id}`;
    const name = deviceFileName(song);
    let size = 0;
    let mime = song.mime || '';

    /*
     * آيفون/سفاري: أي انتظار (await) قبل الحفظ يُلغي «لمسة المستخدم» فيمنع نافذة
     * المشاركة، وتنزيل الملف داخل ذاكرة المتصفح لا يُسجَّل في «الملفات».
     * الحل: رابط مباشر متزامن؛ سفاري نفسه يحفظ الاستجابة المرفقة (attachment)
     * في تطبيق «الملفات ← التنزيلات» بالاسم الحقيقي للمقطع.
     */
    if (isIOSDevice()) {
      saveLink(href, name);
      notify('بدأ الحفظ — افتح تطبيق «الملفات» ← «التنزيلات»');
      return;
    }

    // فحص سريع يُظهر سبب الفشل بدل زر صامت لا يفعل شيئًا.
    try {
      const check = await fetch(href, { method: 'HEAD', credentials: 'same-origin', cache: 'no-store' });
      if (!check.ok) {
        throw new Error(
          check.status === 410
            ? 'الملف لم يبقَ على الخادم — أعد تجهيز المقطع'
            : 'تعذّر تجهيز الملف — أعد تجهيز المقطع',
        );
      }
      size = Number(check.headers.get('content-length')) || 0;
      mime = check.headers.get('content-type') || mime;
    } catch (error) {
      notify(error.message || 'تعذّر الاتصال بالخادم');
      return;
    }

    // ملف كبير: لا نخزّنه في ذاكرة الهاتف، بل نسلّمه لمدير التنزيل في النظام.
    if (size > BLOB_LIMIT) {
      saveLink(href, name);
      notify('ملف كبير — التنزيل مباشر إلى «التنزيلات»');
      return;
    }

    setTransfer({ id: song.id, percent: 0 });
    try {
      const res = await fetch(href, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok || !res.body) {
        throw new Error(res.status === 410 ? 'الملف لم يبقَ على الخادم — أعد تجهيز المقطع' : 'تعذّر تجهيز الملف');
      }
      const blob = await readWithProgress(res, (percent) => setTransfer({ id: song.id, percent }));
      const type = mime || blob.type || 'application/octet-stream';
      const file = new File([blob], name, { type });

      const url = URL.createObjectURL(blob);
      saveLink(url, name);
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
      notify(
        song.kind === 'video'
          ? 'حُفظ على جهازك في «التنزيلات» — لإضافته إلى الاستوديو اضغط «مشاركة» ثم «حفظ الفيديو»'
          : 'حُفظ على جهازك — افتح تطبيق «الملفات» ← «التنزيلات»',
      );
    } catch (error) {
      if (error?.name === 'AbortError') return;
      saveLink(href, name);
      notify('بدأ التنزيل المباشر — تجده في «التنزيلات»');
    } finally {
      setTransfer(null);
    }
  };

  const refetch = async (song) => {
    try {
      await api.refetchSong(song.id);
      notify('نعيد تجهيز المقطع — تابع التقدم في التنزيلات');
      setView('downloads');
      refreshLibrary();
    } catch (error) {
      notify(error.message);
    }
  };

  // مشاركة الملف نفسه (لا الرابط) حتى تستطيع إضافته إلى الاستوديو/الصور أو حفظه في الملفات.
  const share = async (song) => {
    const href = song.downloadUrl || `/api/file/${song.id}`;
    const absolute = new URL(href, window.location.origin).href;

    if (!song.expired && !transfer && navigator.canShare) {
      try {
        const head = await fetch(href, { method: 'HEAD', credentials: 'same-origin', cache: 'no-store' });
        const size = Number(head.headers.get('content-length')) || 0;
        if (head.ok && size > 0 && size <= BLOB_LIMIT) {
          setTransfer({ id: song.id, percent: 0 });
          const res = await fetch(href, { credentials: 'same-origin', cache: 'no-store' });
          if (res.ok && res.body) {
            const blob = await readWithProgress(res, (percent) => setTransfer({ id: song.id, percent }));
            const file = new File([blob], deviceFileName(song), { type: song.mime || blob.type });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({ files: [file], title: song.title });
              notify('احفظ الملف من نافذة المشاركة: «حفظ الفيديو» أو «حفظ في الملفات»');
              return;
            }
          }
        }
      } catch (error) {
        if (error?.name === 'AbortError') return;
      } finally {
        setTransfer(null);
      }
    }

    try {
      if (navigator.share) {
        await navigator.share({ title: song.title, text: `${song.title} — ${song.artist || 'YouTube'}`, url: absolute });
        return;
      }
      await navigator.clipboard.writeText(absolute);
      notify('نُسخ رابط المقطع');
    } catch (error) {
      if (error?.name !== 'AbortError') notify('تعذّرت المشاركة');
    }
  };

  const saveOffline = async (song) => {
    if (savedIds.has(song.id)) {
      notify('المقطع محفوظ على الجهاز بالفعل');
      return;
    }
    try {
      await offline.save(song);
      setSavedIds((set) => new Set(set).add(song.id));
      notify('حُفظ المقطع على جهازك — يعمل بلا إنترنت');
    } catch (error) {
      notify(error.message);
    }
  };

  const login = async (event) => {
    event.preventDefault();
    setLoggingIn(true);
    try {
      await api.login(password);
      setAuthRequired(false);
      setPassword('');
      await refreshLibrary();
      const data = await api.config();
      setConfig(data);
      setSettings(data.settings || settings);
    } catch (error) {
      notify(error.message);
    } finally {
      setLoggingIn(false);
    }
  };

  if (booting) {
    return (
      <div className="boot">
        <Spinner size={26} />
        <span>جارٍ التحميل…</span>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="boot">
        <Icon name="alert" size={26} />
        <span>{bootError}</span>
      </div>
    );
  }

  if (authRequired) {
    return (
      <div className="boot gate">
        <form className="gate-card" onSubmit={login}>
          <span className="eyebrow">قصّها</span>
          <h1>سجّل الدخول</h1>
          <p>هذا الخادم محمي بكلمة مرور.</p>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="كلمة المرور"
            aria-label="كلمة المرور"
            required
          />
          <button type="submit" className="btn primary wide" disabled={loggingIn}>
            {loggingIn ? <Spinner size={16} /> : 'دخول'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="wordmark" onClick={() => setView('home')} aria-label="الرئيسية">
          <span className="logo">
            <Icon name="scissors" size={17} />
          </span>
          <span>
            قصّها<em>قص بدقة اللحظة</em>
          </span>
        </button>
        <div className="topbar-actions">
          {installEvent && (
            <button type="button" className="install-pill" onClick={install}>
              <Icon name="download" size={14} /> تثبيت
            </button>
          )}
          {activeJobs > 0 && (
            <button type="button" className="queue-pill" onClick={() => setView('downloads')}>
              <Spinner size={13} /> {activeJobs} قيد التنفيذ
            </button>
          )}
          <button type="button" className="icon-button" onClick={() => setSettingsOpen(true)} aria-label="الإعدادات">
            <Icon name="settings" size={19} />
          </button>
        </div>
      </header>

      <main className="shell">
        {view === 'home' && (
          <HomeView
            limits={config?.limits}
            onCompose={(item) => openComposer(item, 'trim')}
            onSearch={goSearch}
            notify={notify}
          />
        )}
        {view === 'search' && <SearchView initialQuery={searchQuery} onCompose={openComposer} notify={notify} />}
        {view === 'library' && (
          <LibraryView
            songs={songs}
            stats={stats}
            savedIds={savedIds}
            onPlay={setPlayer}
            onToggleFavorite={toggleFavorite}
            onDelete={removeSong}
            onDownload={download}
            onShare={share}
            onSaveOffline={saveOffline}
            onRefetch={refetch}
            onGoHome={() => setView('home')}
          />
        )}
        {view === 'downloads' && (
          <DownloadsView
            jobs={jobs}
            savedIds={savedIds}
            onCancel={async (id) => {
              try {
                await api.cancel(id);
                notify('أُلغيت المهمة');
              } catch (error) {
                notify(error.message);
              }
            }}
            onPlay={setPlayer}
            onDownload={download}
            onShare={share}
            onSaveOffline={saveOffline}
            onRefetch={refetch}
            onGoHome={() => setView('home')}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="التنقل">
        {NAV.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`nav-item ${view === entry.id ? 'is-active' : ''}`}
            onClick={() => setView(entry.id)}
            aria-current={view === entry.id ? 'page' : undefined}
          >
            <span className="nav-icon">
              <Icon name={entry.icon} size={20} filled={false} />
              {entry.id === 'downloads' && activeJobs > 0 ? <i className="dot" /> : null}
            </span>
            {entry.label}
          </button>
        ))}
      </nav>

      {composer && (
        <Composer
          item={composer.item}
          mode={composer.mode}
          limits={config?.limits}
          defaultQuality={settings.defaultQuality}
          onClose={() => setComposer(null)}
          onStarted={() => {
            setComposer(null);
            setView('downloads');
            notify('بدأت المهمة — تابعها في التنزيلات');
          }}
          notify={notify}
        />
      )}

      {player && (
        <Player
          song={player}
          onClose={() => setPlayer(null)}
          onDownload={download}
          onShare={share}
          onToggleFavorite={toggleFavorite}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          config={config}
          onClose={() => setSettingsOpen(false)}
          onSaved={(values) => setSettings(values)}
          notify={notify}
        />
      )}

      {transfer && (
        <div className="transfer-pill" role="status">
          <Spinner size={13} />
          <span>ننقل الملف إلى جهازك{transfer.percent ? ` · ${transfer.percent}%` : '…'}</span>
        </div>
      )}

      {toast && (
        <div className="toast" role="status" key={toast.id}>
          {toast.message}
        </div>
      )}
    </div>
  );
}
