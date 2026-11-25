import { useMemo, useState } from 'react';
import { Icon } from './Icons.jsx';
import { formatBytes, formatDuration, qualityInfo, timeAgo } from '../lib/format.js';

const FILTERS = [
  { id: 'all', label: 'الكل' },
  { id: 'favorite', label: 'المفضلة' },
  { id: 'audio', label: 'صوت' },
  { id: 'video', label: 'فيديو' },
];

export default function LibraryView({
  songs,
  stats,
  savedIds,
  onPlay,
  onToggleFavorite,
  onDelete,
  onDownload,
  onShare,
  onSaveOffline,
  onRefetch,
  onGoHome,
}) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const text = query.trim().toLowerCase();
    return songs.filter((song) => {
      if (filter === 'favorite' && !song.favorite) return false;
      if ((filter === 'audio' || filter === 'video') && song.kind !== filter) return false;
      if (!text) return true;
      return `${song.title} ${song.artist || ''}`.toLowerCase().includes(text);
    });
  }, [songs, filter, query]);

  return (
    <div className="page library-view">
      <div className="page-heading library-heading">
        <div>
          <span className="eyebrow">مكتبتك</span>
          <h1>مقاطعك</h1>
          <p>سجل ما جهّزته على هذا الجهاز — لا نحتفظ بالملفات على الخادم.</p>
        </div>
        <div className="library-stats">
          <span>
            <strong>{stats?.count || 0}</strong> مقطع
          </span>
          <span>
            <strong>{formatBytes(stats?.bytes || 0)}</strong>
          </span>
        </div>
      </div>

      <div className="library-toolbar">
        <div className="tabs" role="tablist" aria-label="تصفية المكتبة">
          {FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={filter === entry.id}
              className={`tab ${filter === entry.id ? 'is-active' : ''}`}
              onClick={() => setFilter(entry.id)}
            >
              {entry.label}
              {entry.id === 'favorite' && stats?.favorites ? <em>{stats.favorites}</em> : null}
            </button>
          ))}
        </div>
        <div className="search-inline">
          <Icon name="search" size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث في مكتبتك"
            aria-label="بحث في المكتبة"
          />
        </div>
      </div>

      {!songs.length && (
        <div className="empty">
          <Icon name="library" size={26} />
          <p>مكتبتك فارغة — نزّل أول مقطع.</p>
          <button type="button" className="btn subtle" onClick={onGoHome}>
            ابدأ من الرئيسية
          </button>
        </div>
      )}

      {songs.length > 0 && !visible.length && (
        <div className="empty">
          <Icon name="search" size={24} />
          <p>لا مقاطع تطابق هذا الاختيار.</p>
        </div>
      )}

      <div className="song-list">
        {visible.map((song) => {
          const info = qualityInfo(song.quality);
          const saved = savedIds?.has(song.id);
          const expired = Boolean(song.expired);
          return (
            <article className="song-row" key={song.id}>
              <button
                type="button"
                className="song-thumb"
                onClick={() => (expired ? onRefetch(song) : onPlay(song))}
                aria-label={expired ? 'إعادة تجهيز' : 'تشغيل'}
              >
                {song.thumbnail ? <img src={song.thumbnail} alt="" loading="lazy" /> : <span className="media-fallback" />}
                <span className="play-badge">
                  <Icon name="play" size={16} />
                </span>
              </button>

              <div className="song-body">
                <h3 title={song.title}>{song.title}</h3>
                <p>
                  {song.artist || 'YouTube'} · {timeAgo(song.addedAt)}
                </p>
                <div className="library-meta">
                  <em>{info.label}</em>
                  <span>{formatBytes(song.size)}</span>
                  {song.trimStart != null && <span>مقطع مخصص</span>}
                  {song.duration ? <span>{formatDuration(song.duration)}</span> : null}
                  {saved && <span className="archive-badge">محفوظ على الجهاز</span>}
                  {expired && <span className="expired-badge">حُذف من الخادم</span>}
                </div>
              </div>

              <div className="library-actions">
                <button
                  type="button"
                  className={`icon-button ${song.favorite ? 'is-favorite' : ''}`}
                  onClick={() => onToggleFavorite(song)}
                  aria-label={song.favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                >
                  <Icon name="heart" size={17} filled={Boolean(song.favorite)} />
                </button>
                {expired ? (
                  <button type="button" className="icon-button" onClick={() => onRefetch(song)} aria-label="إعادة تجهيز">
                    <Icon name="download" size={17} />
                  </button>
                ) : (
                  <>
                    <button type="button" className="icon-button" onClick={() => onDownload(song)} aria-label="تنزيل">
                      <Icon name="download" size={17} />
                    </button>
                    <button type="button" className="icon-button" onClick={() => onShare(song)} aria-label="مشاركة">
                      <Icon name="share" size={17} />
                    </button>
                    <button type="button" className="icon-button" onClick={() => onSaveOffline(song)} aria-label="حفظ على الجهاز">
                      <Icon name={saved ? 'check' : 'folder'} size={17} />
                    </button>
                  </>
                )}
                <button type="button" className="icon-button danger" onClick={() => onDelete(song)} aria-label="حذف">
                  <Icon name="trash" size={17} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
