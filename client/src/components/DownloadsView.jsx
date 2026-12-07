import { Icon, Spinner } from './Icons.jsx';
import { formatBytes, formatDuration, qualityInfo, timeAgo } from '../lib/format.js';

const STATE_LABELS = {
  queued: 'في الطابور',
  downloading: 'جارٍ التنزيل',
  processing: 'جارٍ التجهيز',
  done: 'جاهز',
  error: 'تعذّر',
  canceled: 'أُلغي',
};

const STAGE_LABELS = {
  queued: 'بانتظار الدور',
  downloading: 'جارٍ التنزيل',
  preparing: 'يقرأ البث',
  recording: 'يسجّل البث المباشر',
  merging: 'دمج الصوت والصورة',
  converting: 'تحويل الصيغة',
  finalizing: 'تجهيز الملف',
  finished: 'اكتمل',
  canceled: 'أُلغي',
};

export default function DownloadsView({
  jobs,
  onCancel,
  onPlay,
  onShare,
  onDownload,
  onSaveOffline,
  onRefetch,
  savedIds,
  onGoHome,
}) {
  const active = jobs.filter((job) => ['queued', 'downloading', 'processing'].includes(job.state));
  const finished = jobs.filter((job) => !['queued', 'downloading', 'processing'].includes(job.state));

  return (
    <div className="page downloads-view">
      <div className="page-heading">
        <span className="eyebrow">التنزيلات</span>
        <h1>طابور التنزيل</h1>
        <p>تابع التقدم لحظة بلحظة، ونزّل المقطع فور جهوزه — لا نبقي أي ملف على الخادم.</p>
      </div>

      {!jobs.length && (
        <div className="empty">
          <Icon name="download" size={26} />
          <p>لا توجد تنزيلات بعد.</p>
          <button type="button" className="btn subtle" onClick={onGoHome}>
            ابدأ من الرئيسية
          </button>
        </div>
      )}

      {active.length > 0 && (
        <section className="job-group">
          <h2 className="group-title">
            قيد التنفيذ <span>{active.length}</span>
          </h2>
          {active.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              savedIds={savedIds}
              onCancel={onCancel}
              onPlay={onPlay}
              onShare={onShare}
              onDownload={onDownload}
              onSaveOffline={onSaveOffline}
              onRefetch={onRefetch}
            />
          ))}
        </section>
      )}

      {finished.length > 0 && (
        <section className="job-group">
          <h2 className="group-title">
            الأحدث <span>{finished.length}</span>
          </h2>
          {finished.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              savedIds={savedIds}
              onCancel={onCancel}
              onPlay={onPlay}
              onShare={onShare}
              onDownload={onDownload}
              onSaveOffline={onSaveOffline}
              onRefetch={onRefetch}
            />
          ))}
        </section>
      )}
    </div>
  );
}

function JobCard({ job, savedIds, onCancel, onPlay, onShare, onDownload, onSaveOffline, onRefetch }) {
  const running = ['queued', 'downloading', 'processing'].includes(job.state);
  const isIndeterminate = job.state === 'downloading' && (job.progress || 0) < 2;
  const info = qualityInfo(job.quality);
  const song = job.song;
  const saved = song && savedIds?.has(song.id);

  return (
    <article className={`job-card state-${job.state}`}>
      <div className="job-top">
        <div className="thumb">
          {job.thumbnail ? <img src={job.thumbnail} alt="" loading="lazy" /> : <span className="media-fallback" />}
          <span className="kind-badge">{job.kind === 'audio' ? <Icon name="music" size={13} /> : <Icon name="video" size={13} />}</span>
        </div>
        <div className="job-info">
          <h3 title={job.title}>{job.title}</h3>
          <p>{job.artist}</p>
          <div className="job-meta">
            <em>{info.label}</em>
            {job.trimStart != null && <span>مقطع مخصص</span>}
            {job.size ? <span>{formatBytes(job.size)}</span> : null}
            {job.state === 'done' && job.finishedAt ? <span>{timeAgo(job.finishedAt)}</span> : null}
            {job.duration ? <span>{formatDuration(job.trimStart != null ? job.trimEnd - job.trimStart : job.duration)}</span> : null}
          </div>
        </div>
        {running && (
          <button type="button" className="icon-button danger" onClick={() => onCancel(job.id)} aria-label="إلغاء">
            <Icon name="close" size={17} />
          </button>
        )}
      </div>

      {running && (
        <div className="job-progress">
          <div
            className={`progress ${isIndeterminate ? 'is-indeterminate' : ''}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(job.progress || 0)}
          >
            <div className="progress-bar" style={{ width: `${Math.max(2, job.progress || 0)}%` }} />
          </div>
          <div className="progress-meta">
            <span className="stage">
              {job.state === 'queued' ? (
                <>
                  <Spinner size={13} /> في الطابور{job.queuePosition ? ` · ترتيبك ${job.queuePosition}` : ''}
                </>
              ) : (
                <>
                  <Spinner size={13} /> {STAGE_LABELS[job.stage] || STATE_LABELS[job.state]}
                </>
              )}
            </span>
            <span>
              {job.state !== 'queued' && !isIndeterminate ? `${Math.round(job.progress || 0)}%` : ''}
              {job.speed ? ` · ${formatBytes(job.speed)}/ث` : ''}
              {job.eta && !isIndeterminate ? ` · متبقٍ ${job.eta}` : ''}
            </span>
          </div>
        </div>
      )}

      {job.state === 'error' && (
        <div className="notice is-error small">
          <Icon name="alert" size={15} />
          <span>{job.error || 'تعذّر التنزيل'}</span>
        </div>
      )}

      {song && song.expired && (
        <div className="job-actions">
          <button type="button" className="btn small-secondary" onClick={() => onRefetch(song)}>
            <Icon name="download" size={15} /> أعد التجهيز (الملف لم يبقَ على الخادم)
          </button>
        </div>
      )}

      {song && !song.expired && (
        <div className="job-actions">
          <button type="button" className="btn small-secondary" onClick={() => onPlay(song)}>
            <Icon name="play" size={15} /> تشغيل
          </button>
          <button type="button" className="btn small-secondary" onClick={() => onDownload(song)}>
            <Icon name="download" size={15} /> تنزيل
          </button>
          <button type="button" className="btn small-secondary" onClick={() => onShare(song)}>
            <Icon name="share" size={15} /> مشاركة
          </button>
          <button
            type="button"
            className={`btn small-secondary ${saved ? 'is-done' : ''}`}
            onClick={() => onSaveOffline(song)}
          >
            <Icon name={saved ? 'check' : 'folder'} size={15} /> {saved ? 'محفوظ' : 'حفظ على الجهاز'}
          </button>
        </div>
      )}
    </article>
  );
}
