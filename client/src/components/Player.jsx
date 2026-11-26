import { Icon } from './Icons.jsx';
import { formatBytes, formatDuration, qualityInfo } from '../lib/format.js';

export default function Player({ song, onClose, onDownload, onShare, onToggleFavorite }) {
  const isVideo = song.kind === 'video';
  const info = qualityInfo(song.quality);

  return (
    <div className="overlay player-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="player-card" role="dialog" aria-modal="true" aria-label={song.title}>
        <header className="player-head">
          <div>
            <span className="eyebrow">{isVideo ? 'فيديو' : 'صوت'} · {info.label}</span>
            <h2>{song.title}</h2>
            <p>{song.artist}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="إغلاق">
            <Icon name="close" size={20} />
          </button>
        </header>

        {isVideo ? (
          <video
            className="player-media"
                    src={song.streamUrl || `/api/stream/${song.id}`}
            poster={song.thumbnail || undefined}
            controls
            autoPlay
            playsInline
          />
        ) : (
          <div className="player-audio">
            <div className="player-art">
              {song.thumbnail ? <img src={song.thumbnail} alt="" /> : <Icon name="music" size={40} />}
            </div>
            <audio src={song.streamUrl || `/api/stream/${song.id}`} controls autoPlay />
          </div>
        )}

        <div className="player-meta">
          <span>{formatBytes(song.size)}</span>
          {song.trimStart != null && <span>مقطع مخصص</span>}
          {song.duration ? <span>{formatDuration(song.duration)}</span> : null}
        </div>

        <div className="player-actions">
          <button type="button" className="btn small-secondary" onClick={() => onDownload(song)}>
            <Icon name="download" size={15} /> تنزيل
          </button>
          <button type="button" className="btn small-secondary" onClick={() => onShare(song)}>
            <Icon name="share" size={15} /> مشاركة
          </button>
          <button
            type="button"
            className={`btn small-secondary ${song.favorite ? 'is-done' : ''}`}
            onClick={() => onToggleFavorite(song)}
          >
            <Icon name="heart" size={15} filled={Boolean(song.favorite)} /> {song.favorite ? 'في المفضلة' : 'المفضلة'}
          </button>
        </div>
      </section>
    </div>
  );
}
