import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { Icon, Spinner } from './Icons.jsx';
import {
  QUALITIES,
  clamp,
  estimateBytes,
  formatBytes,
  formatDuration,
  parseTimecode,
  qualityInfo,
} from '../lib/format.js';

const QUICK_STEPS = [15, 30, 60, 120, 300];
const LIVE_STEPS = [30, 60, 180, 300, 600];

export default function Composer({ item, mode = 'trim', limits, defaultQuality, onClose, onStarted, notify }) {
  const fallbackDuration = Number(item.duration) || 0;
  const [probe, setProbe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [quality, setQuality] = useState(defaultQuality || 'audio');
  const [trimming, setTrimming] = useState(mode === 'trim');
  const [liveSeconds, setLiveSeconds] = useState(60);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(Math.min(fallbackDuration || 60, fallbackDuration || 60) || 60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const trackRef = useRef(null);
  const [dragging, setDragging] = useState(null);

  const duration = probe?.durationSeconds || fallbackDuration || 0;
  const title = probe?.title || item.title || 'مقطع يوتيوب';
  const artist = probe?.artist || item.artist || 'YouTube';
  const thumbnail = probe?.thumbnail || item.thumbnail || '';
  const isLive = Boolean(probe?.isLive);
  const maxLiveSeconds = Number(limits?.maxLiveSeconds) || 600;
  const liveOptions = LIVE_STEPS.filter((step) => step <= maxLiveSeconds);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await api.formats(item.url);
        if (!alive) return;
        setProbe(data);
        const total = data.durationSeconds || fallbackDuration || 0;
        if (total) {
          setStart(0);
          setEnd(mode === 'trim' ? Math.min(total, 60) : total);
        }
        // البث المباشر يُسجَّل من اللحظة الحالية، فلا معنى لقصّ زمني عليه.
        if (data.isLive) setTrimming(false);
      } catch (err) {
        if (alive) setLoadError(err.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.url]);

  useEffect(() => {
    if (!trimming && duration) setEnd(duration);
  }, [trimming, duration]);

  const clipSeconds = Math.max(0, end - start);
  const estimated = useMemo(
    () => estimateBytes(quality, isLive ? liveSeconds : trimming ? clipSeconds : duration),
    [quality, isLive, liveSeconds, trimming, clipSeconds, duration],
  );

  const qualities = useMemo(() => {
    const heights = probe?.heights || [];
    return QUALITIES.filter((entry) => {
      if (!entry.video) return probe?.hasAudio !== false;
      if (entry.key === 'best') return true;
      if (!heights.length) return true;
      return Number(entry.key) <= heights[0];
    });
  }, [probe]);

  const validation = useMemo(() => {
    if (loadError) return loadError;
    if (isLive) {
      if (liveSeconds < 10) return 'اختر مدة تسجيل لا تقل عن ١٠ ثوانٍ';
      if (liveSeconds > maxLiveSeconds) return `أقصى مدة للتسجيل ${Math.round(maxLiveSeconds / 60)} دقيقة`;
      if (limits?.maxFileMb && estimated > limits.maxFileMb * 1024 * 1024)
        return 'التسجيل أكبر من حد التخزين — اختر مدة أقصر أو جودة أقل';
      return null;
    }
    if (loading) return null;
    if (limits?.maxSourceSeconds && duration > limits.maxSourceSeconds) return 'مدة المصدر أكبر من الحد المسموح على هذا الخادم';
    if (trimming && clipSeconds < 1) return 'اختر مدة لا تقل عن ثانية';
    if (trimming && limits?.maxClipSeconds && clipSeconds > limits.maxClipSeconds)
      return 'المقطع المحدد أطول من الحد المسموح';
    if (limits?.maxFileMb && estimated > limits.maxFileMb * 1024 * 1024) return 'الحجم التقريبي أكبر من حد التخزين';
    if (!duration) return 'تعذّر تحديد مدة المقطع';
    return null;
  }, [loadError, isLive, liveSeconds, maxLiveSeconds, loading, limits, duration, trimming, clipSeconds, estimated]);

  const ratio = (value) => (duration > 0 ? clamp(value / duration, 0, 1) : 0);

  const pointFromEvent = (event) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return 0;
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    return Math.round(x * duration);
  };

  const onPointerMove = (event) => {
    if (!dragging) return;
    const value = pointFromEvent(event);
    if (dragging === 'start') setStart(clamp(value, 0, Math.max(0, end - 1)));
    else setEnd(clamp(value, start + 1, duration));
  };

  const quick = (seconds) => {
    setTrimming(true);
    const span = Math.min(seconds, duration - start);
    setEnd(Math.max(start + 1, start + span));
  };

  const submit = async () => {
    if (validation) {
      setError(validation);
      notify(validation);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload = {
        url: item.url,
        quality,
        title,
        artist,
        thumbnail,
        duration: isLive ? null : duration,
        live: isLive,
        liveSeconds: isLive ? liveSeconds : null,
        start: !isLive && trimming ? Math.round(start) : null,
        end: !isLive && trimming ? Math.round(end) : null,
      };
      const data = await api.createDownload(payload);
      onStarted(data.job);
    } catch (err) {
      setError(err.message);
      notify(err.message);
      setBusy(false);
    }
  };

  const onOverlayDown = (event) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <div className="overlay" onMouseDown={onOverlayDown}>
      <section className="sheet composer" role="dialog" aria-modal="true" aria-labelledby="composer-title">
        <header className="sheet-head">
          <div>
            <span className="eyebrow">
              <Icon name={isLive ? 'clock' : 'scissors'} size={14} />{' '}
              {isLive ? 'بث مباشر' : trimming ? 'قص ذكي' : 'تنزيل كامل'}
            </span>
            <h2 id="composer-title">
              {isLive ? 'سجّل من البث المباشر' : trimming ? 'خذ اللحظة التي تريدها' : 'نزّل المقطع كاملًا'}
            </h2>
            <p>{isLive ? 'نسجّل من اللحظة الحالية — اختر المدة والجودة.' : 'حدّد الوقت والجودة، والباقي علينا.'}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="إغلاق">
            <Icon name="close" size={20} />
          </button>
        </header>

        <div className="composer-media">
          {thumbnail ? <img src={thumbnail} alt="" /> : <span className="media-fallback" />}
          <div>
            <h3 title={title}>{title}</h3>
            <p>
              {artist}
              {isLive ? ' · بث مباشر الآن' : duration ? ` · ${formatDuration(duration)}` : ''}
            </p>
          </div>
        </div>

        {!isLive && (
        <div className="mode-switch" role="tablist" aria-label="نوع العملية">
          <button
            type="button"
            role="tab"
            aria-selected={trimming}
            className={trimming ? 'is-active' : ''}
            onClick={() => setTrimming(true)}
          >
            <Icon name="scissors" size={15} /> مقطع محدد
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!trimming}
            className={!trimming ? 'is-active' : ''}
            onClick={() => setTrimming(false)}
          >
            <Icon name="download" size={15} /> المقطع كاملًا
          </button>
        </div>
        )}

        {isLive && (
          <div className="trim-section live-section">
            <div className="notice">
              <Icon name="clock" size={16} />
              <span>التسجيل يبدأ من الآن ويسير بالزمن الحقيقي — اترك الصفحة مفتوحة حتى ينتهي.</span>
            </div>
            <span className="section-label">مدة التسجيل</span>
            <div className="chips">
              {liveOptions.map((step) => (
                <button
                  key={step}
                  type="button"
                  className={`chip ${liveSeconds === step ? 'is-active' : ''}`}
                  onClick={() => setLiveSeconds(step)}
                >
                  {step < 60 ? `${step} ثانية` : `${step / 60} دقيقة`}
                </button>
              ))}
            </div>
          </div>
        )}

        {trimming && !isLive && (
          <div className="trim-section">
            <div
              className="range"
              ref={trackRef}
              dir="ltr"
              onPointerMove={onPointerMove}
              onPointerUp={() => setDragging(null)}
              onPointerCancel={() => setDragging(null)}
            >
              <div className="range-thumb" style={{ backgroundImage: thumbnail ? `url(${thumbnail})` : undefined }} />
              <div
                className="range-fill"
                style={{ left: `${ratio(start) * 100}%`, width: `${Math.max(0, (ratio(end) - ratio(start)) * 100)}%` }}
              />
              <button
                type="button"
                className="range-handle start"
                style={{ left: `${ratio(start) * 100}%` }}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDragging('start');
                }}
                aria-label="بداية المقطع"
              >
                <span />
              </button>
              <button
                type="button"
                className="range-handle end"
                style={{ left: `${ratio(end) * 100}%` }}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDragging('end');
                }}
                aria-label="نهاية المقطع"
              >
                <span />
              </button>
            </div>

            <div className="range-times">
              <label>
                <span>البداية</span>
                <input
                  value={formatDuration(start)}
                  onChange={(event) => setStart(clamp(parseTimecode(event.target.value), 0, Math.max(0, end - 1)))}
                  inputMode="numeric"
                  dir="ltr"
                />
              </label>
              <span className="clip-length">
                <Icon name="clock" size={14} /> {formatDuration(clipSeconds)}
              </span>
              <label>
                <span>النهاية</span>
                <input
                  value={formatDuration(end)}
                  onChange={(event) => setEnd(clamp(parseTimecode(event.target.value), start + 1, duration))}
                  inputMode="numeric"
                  dir="ltr"
                />
              </label>
            </div>

            <div className="chips">
              {QUICK_STEPS.map((step) => (
                <button key={step} type="button" className="chip" onClick={() => quick(step)}>
                  {step < 60 ? `${step} ثانية` : `${step / 60} دقيقة`}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="quality-section">
          <span className="section-label">الجودة</span>
          <div className="quality-grid">
            {qualities.map((entry) => {
              const active = quality === entry.key;
              return (
                <button
                  key={entry.key}
                  type="button"
                  className={`quality ${active ? 'is-active' : ''}`}
                  onClick={() => setQuality(entry.key)}
                  aria-pressed={active}
                >
                  <strong>{entry.label}</strong>
                  <span>{entry.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="composer-foot">
          <div className="estimate">
            <span>الحجم التقريبي</span>
            <strong>{estimated ? `~${formatBytes(estimated)}` : '—'}</strong>
            <em>{qualityInfo(quality).label}</em>
          </div>
          <button type="button" className="btn primary wide" onClick={submit} disabled={busy || Boolean(validation) || loading}>
            {busy ? <Spinner size={17} /> : loading ? <Spinner size={17} /> : <Icon name="download" size={17} />}
            {loading ? 'جارٍ قراءة بيانات المقطع' : isLive ? 'سجّل الآن' : trimming ? 'قص ونزّل' : 'ابدأ التنزيل'}
          </button>
        </div>

        {(error || validation) && (
          <div className="notice is-error">
            <Icon name="alert" size={16} />
            <span>{error || validation}</span>
          </div>
        )}
      </section>
    </div>
  );
}
