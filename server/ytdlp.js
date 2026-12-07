import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { FFMPEG_DIR, YTDLP } from './bin.js';
import { limits, paths } from './config.js';

const BASE = ['--no-warnings', '--ignore-config', '--socket-timeout', '20'];

/*
 * عملاء يوتيوب: كل عميل يمر بفحص مختلف، ويوتيوب يحجب عميلًا ويترك آخر.
 * فرض عميل واحد (كما كان) يعني أن أول تحديث من يوتيوب يوقف الموقع كله،
 * لذلك نجرّب سلسلة عملاء ونحتفظ بأول عميل ينجح.
 */
const DEFAULT_CLIENTS = ['default', 'tv', 'ios', 'android_vr', 'mweb'];

let activeClient = null;

function baseArgs(client) {
  const args = [...BASE];
  const cookies = cookiesFile();
  if (cookies) args.push('--cookies', cookies);
  if (extractorOverride()) args.push('--extractor-args', extractorOverride());
  else if (client && client !== 'default') args.push('--extractor-args', `youtube:player_client=${client}`);
  if (process.env.YTDLP_PROXY) args.push('--proxy', process.env.YTDLP_PROXY);
  return args;
}

const extractorOverride = () => String(process.env.YTDLP_EXTRACTOR_ARGS || '').trim();

export function clientChain() {
  const raw = String(process.env.YTDLP_CLIENTS || '').trim();
  const list = raw ? raw.split(/[,\s]+/).filter(Boolean) : [];
  return list.length ? list : [...DEFAULT_CLIENTS];
}

export function noteClient(client) {
  if (client && client !== activeClient) {
    activeClient = client;
    console.log(`[ytdlp] client → ${client}`);
  }
}

/* العميل الناجح أولًا، ثم بقية السلسلة كخطة بديلة. */
export function downloadClients(count = 2) {
  const chain = clientChain();
  const first = activeClient && chain.includes(activeClient) ? activeClient : chain[0];
  const order = [first, ...chain.filter((client) => client !== first)];
  return order.slice(0, Math.max(1, count));
}

/*
 * الكوكيز: مسار صريح من البيئة، أو ملف cookies.txt داخل مجلد البيانات.
 * يُقرأ عند كل طلب حتى يكفي رفع الملف لتحديثه بلا إعادة تشغيل.
 */
export function cookiesFile() {
  const explicit = String(process.env.YTDLP_COOKIES || '').trim();
  if (explicit) return explicit;
  const fallback = path.join(paths.data, 'cookies.txt');
  try {
    if (fs.statSync(fallback).size > 0) return fallback;
  } catch {}
  return '';
}

export function ytdlpInfo() {
  return {
    cookies: Boolean(cookiesFile()),
    proxy: Boolean(process.env.YTDLP_PROXY),
    extractorOverride: Boolean(extractorOverride()),
    client: activeClient || clientChain()[0],
    clients: clientChain(),
  };
}
const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export function isYoutubeUrl(value) {
  try {
    const url = new URL(String(value));
    return (url.protocol === 'http:' || url.protocol === 'https:') && HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function youtubeId(value) {
  try {
    const url = new URL(String(value));
    if (url.hostname === 'youtu.be' || url.hostname === 'www.youtu.be') {
      return url.pathname.split('/').filter(Boolean)[0] || null;
    }
    const v = url.searchParams.get('v');
    if (v) return v;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') {
      return parts[1] || null;
    }
    return null;
  } catch {
    const bare = /^[a-zA-Z0-9_-]{11}$/.exec(String(value).trim());
    return bare ? bare[0] : null;
  }
}

export function proxiedThumb(id, quality = 'hqdefault') {
  const target = `https://i.ytimg.com/vi/${id}/${quality}.jpg`;
  return `/api/thumb?url=${encodeURIComponent(target)}`;
}

function stripError(stderr) {
  const lines = String(stderr)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const raw = lines.find((line) => line.includes('ERROR:')) || lines[lines.length - 1] || '';
  return raw.replace(/^ERROR:\s*/i, '').replace(/^\[[^\]]+\]\s*/, '');
}

export function friendlyError(raw) {
  const text = String(raw || '');
  if (/Sign in to confirm|confirm you're not a bot|requires authentication|cookies/i.test(text)) {
    return 'يوتيوب طلب تحققًا لهذا الطلب — أعد المحاولة بعد قليل أو جرّب مقطعًا آخر';
  }
  if (/Private video|This video is private/i.test(text)) return 'هذا المقطع خاص ولا يمكن تنزيله';
  if (/Video unavailable|This video is not available|removed/i.test(text)) return 'المقطع غير متاح أو محذوف';
  if (/Requested format is not available/i.test(text)) return 'الجودة المطلوبة غير متاحة لهذا المقطع — جرّب جودة أخرى';
  if (/members-only|join this channel/i.test(text)) return 'المقطع مخصص للأعضاء ولا يمكن تنزيله';
  if (/age-restricted|age restricted/i.test(text)) return 'المقطع مقيّد بالعمر ويحتاج تسجيل دخول';
  if (/live stream recording is not available|live event will begin|premieres in|is_upcoming/i.test(text)) {
    return 'هذا البث لم يبدأ بعد أو انتهى تسجيله — انتظر بدء البث ثم أعد المحاولة';
  }
  if (/timed? out|timeout|ETIMEDOUT/i.test(text)) return 'انتهت مهلة الاتصال بيوتيوب — أعد المحاولة';
  if (!text) return 'تعذّر إتمام التنزيل';
  return text.slice(0, 220);
}

const RETRYABLE =
  /sign in to confirm|not a bot|confirm you.{0,3}re not a bot|requires authentication|cookies|nsig|unable to extract|player response|requested format is not available|http error 4\d\d|playability|no video formats|no formats found|unavailable/i;

export function isBlockingError(text) {
  return RETRYABLE.test(String(text || ''));
}

export function run(args, { timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!YTDLP) {
      reject(new Error('أداة يوتيوب (yt-dlp) غير مثبّتة على الخادم'));
      return;
    }
    const child = spawn(YTDLP, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGKILL');
      } catch {}
      reject(new Error('انتهت مهلة الطلب — أعد المحاولة'));
    }, timeout);

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-8000);
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(stripError(stderr)));
    });
  });
}

/*
 * تشغيل أمر يوتيوب مع تدوير العملاء: إذا حجب العميل الحالي ننتقل إلى التالي
 * بدل إبلاغ المستخدم بالفشل. الخطأ غير المتعلق بالحجب يُعاد فورًا.
 */
export async function runYouTube(makeArgs, options = {}) {
  const order = downloadClients(clientChain().length);
  let last = '';
  for (const client of order) {
    try {
      const out = await run(makeArgs(client), options);
      noteClient(client);
      return out;
    } catch (error) {
      last = error?.message || String(error);
      if (!isBlockingError(last)) throw new Error(friendlyError(last));
      console.warn(`[ytdlp] client ${client} blocked: ${last.slice(0, 120)}`);
    }
  }
  throw new Error(friendlyError(last));
}

function memoize(ttl, max) {
  const store = new Map();
  const inflight = new Map();
  return function cached(key, factory) {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttl) {
      store.delete(key);
      store.set(key, hit);
      return hit.value;
    }
    if (inflight.has(key)) return inflight.get(key);
    const promise = factory()
      .then((value) => {
        store.set(key, { at: Date.now(), value });
        while (store.size > max) store.delete(store.keys().next().value);
        return value;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  };
}

const searchCache = memoize(10 * 60 * 1000, 150);
const probeCache = memoize(5 * 60 * 1000, 250);

export function search(query, limit) {
  const normalized = String(query).trim();
  const count = Math.min(Math.max(Number(limit) || 18, 1), 40);
  return searchCache(`${normalized}|${count}`, async () => {
    const out = await runYouTube(
      (client) => [...baseArgs(client), '--flat-playlist', '--dump-single-json', `ytsearch${count}:${normalized}`],
      { timeout: 45000 },
    );
    const data = JSON.parse(out);
    const items = (data.entries || [])
      .filter((entry) => entry && entry.id)
      .map((entry) => ({
        id: entry.id,
        url: `https://www.youtube.com/watch?v=${entry.id}`,
        title: entry.title || 'بدون عنوان',
        artist: entry.channel || entry.uploader || 'YouTube',
        duration: Number(entry.duration) || 0,
        thumbnail: proxiedThumb(entry.id),
      }));
    return { query: normalized, items };
  });
}

function pickThumb(data, id) {
  const list = Array.isArray(data.thumbnails) ? [...data.thumbnails] : [];
  list.sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
  const best = list[0]?.url;
  if (best && /^https:\/\//.test(best)) {
    return `/api/thumb?url=${encodeURIComponent(best)}`;
  }
  return proxiedThumb(id || data.id, 'maxresdefault');
}

export function probe(url) {
  if (!isYoutubeUrl(url)) throw new Error('روابط YouTube فقط');
  const id = youtubeId(url);
  return probeCache(String(url), async () => {
    const out = await runYouTube((client) => [...baseArgs(client), '--no-playlist', '-J', String(url)], {
      timeout: 60000,
    });
    const data = JSON.parse(out);
    if (data._type === 'playlist' && data.entries?.length === 1) Object.assign(data, data.entries[0]);
    const formats = Array.isArray(data.formats) ? data.formats : [];

    const heights = [...new Set(formats.map((f) => f.height).filter((h) => Number.isFinite(h) && h > 0))].sort(
      (a, b) => b - a,
    );
    const videoFormat = formats.find((f) => f.vcodec && f.vcodec !== 'none') || {};
    const audioFormat = formats.find((f) => f.acodec && f.acodec !== 'none') || {};

    return {
      id: data.id || id,
      title: data.title || 'مقطع يوتيوب',
      artist: data.uploader || data.channel || 'YouTube',
      durationSeconds: Number(data.duration) || 0,
      thumbnail: pickThumb(data, id),
      isLive: Boolean(data.is_live || data.live_status === 'is_live' || data.live_status === 'is_upcoming'),
      heights,
      hasAudio: Boolean(audioFormat.acodec && audioFormat.acodec !== 'none'),
      site: 'Youtube',
      fps: videoFormat.fps || data.fps || null,
      vcodec: videoFormat.vcodec || null,
      acodec: audioFormat.acodec || null,
    };
  });
}

export const QUALITY_KEYS = new Set(['audio', 'best', '2160', '1440', '1080', '720', '480', '360', '240']);

function formatSelector(quality) {
  // نفضّل AAC المضغوط أصلًا حتى يُنسخ الصوت بلا إعادة ترميز (أسرع بكثير)
  if (quality === 'audio') return 'bestaudio[ext=m4a]/bestaudio/best';
  // H.264 (avc1) أولًا: يوتيوب يقدّم AV1/VP9 داخل حاوية mp4 أيضًا، وهي لا تفتح
  // على آيفون فتظهر الشاشة سوداء. مع AAC (m4a) ليُنسخ الصوت بلا إعادة ترميز.
  if (quality === 'best') {
    return 'bv*[vcodec^=avc1]+ba[ext=m4a]/bv*[vcodec^=avc1]+ba/bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b';
  }
  const height = Number(quality) || 720;
  return `bv*[height<=${height}][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=${height}][vcodec^=avc1]+ba/bv*[height<=${height}][ext=mp4]+ba[ext=m4a]/bv*[height<=${height}]+ba/b[height<=${height}]/b`;
}

function hms(totalSeconds) {
  const secs = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/*
 * البث المباشر لا يُنزَّل كملف جاهز: يُقرأ كقائمة HLS متجددة. لذلك نطلب من yt-dlp
 * روابط المسارات (-g) ونسجّل منها بواسطة ffmpeg لمدة محددة وبسرعة النسخ بلا
 * إعادة ترميز. نُبقي avc1 أولًا حتى يبقى الفيديو متوافقًا مع آيفون.
 */
export function liveSelector(quality) {
  if (quality === 'audio') return 'ba/ba*/bestaudio/best';
  const cap = quality === 'best' ? '' : `[height<=${Number(quality) || 720}]`;
  return [`bv*${cap}[vcodec^=avc1]+ba`, `bv*${cap}+ba`, `b${cap}`, 'b'].join('/');
}

export async function liveUrls(url, quality) {
  if (!isYoutubeUrl(url)) throw new Error('روابط YouTube فقط');
  const out = await runYouTube(
    (client) => [...baseArgs(client), '--no-playlist', '-g', '-f', liveSelector(quality), String(url)],
    { timeout: 60000 },
  );
  const urls = String(out)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^https?:\/\//.test(line));
  if (!urls.length) throw new Error('تعذّر قراءة البث المباشر — تأكد أن البث يعمل الآن');
  if (quality === 'audio') return { video: null, audio: urls[0] };
  if (urls.length === 1) return { video: urls[0], audio: null };
  return { video: urls[0], audio: urls[1] };
}

export function buildDownloadArgs(job, template, client = null) {
  const args = [
    ...baseArgs(client),
    '--no-playlist',
    '--newline',
    '--no-mtime',
    '--retries',
    '5',
    '--fragment-retries',
    '5',
    // يوتيوب يحدّ سرعة كل اتصال؛ الطلبات المجزأة تسحب أسرع بكثير من اتصال واحد.
    '--http-chunk-size',
    '5M',
    '-N',
    String(limits.downloadFragments),
    '-o',
    template,
    '-f',
    formatSelector(job.quality),
  ];

  if (job.quality === 'audio') {
    // m4a بدل mp3: يوتيوب يقدّم AAC أصلًا، فينسخ yt-dlp الصوت كما هو (بدون ffmpeg encode).
    // إعادة الترميز إلى MP3 كانت تستهلك المعالج كاملًا وتُبطئ التنزيل أكثر من التنزيل نفسه.
    args.push('-x', '--audio-format', 'm4a', '--audio-quality', '0');
  } else {
    args.push('--merge-output-format', 'mp4');
  }

  if (job.trimStart != null && job.trimEnd != null && job.trimEnd > job.trimStart) {
    // القص عند أقرب keyframe بدل --force-keyframes-at-cuts الذي يعيد ترميز المقطع كاملًا
    args.push('--download-sections', `*${hms(job.trimStart)}-${hms(job.trimEnd)}`);
  }

  if (FFMPEG_DIR) args.push('--ffmpeg-location', FFMPEG_DIR);

  args.push(job.url);
  return args;
}
