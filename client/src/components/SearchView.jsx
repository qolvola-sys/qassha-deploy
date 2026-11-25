import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { Icon, Spinner } from './Icons.jsx';
import { formatDuration } from '../lib/format.js';

export default function SearchView({ initialQuery, onCompose, notify }) {
  const [query, setQuery] = useState(initialQuery || '');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef(null);

  const run = async (text, limit = 18) => {
    const value = String(text || '').trim();
    if (value.length < 2) {
      notify('اكتب كلمتين على الأقل للبحث');
      return;
    }
    setLoading(true);
    setError(null);
    setSearched(true);
    try {
      const data = await api.search(value, limit);
      setItems(data.items || []);
    } catch (err) {
      setError(err.message);
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery && initialQuery.trim().length >= 2) run(initialQuery);
    else inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  return (
    <div className="page search-view">
      <div className="page-heading">
        <span className="eyebrow">بحث</span>
        <h1>ابحث عن مقطعك</h1>
        <p>نتائج يوتيوب مباشرة — اختر «قص» لتحديد لحظة أو «تنزيل كامل».</p>
      </div>

      <form
        className="search-bar"
        onSubmit={(event) => {
          event.preventDefault();
          run(query);
        }}
      >
        <Icon name="search" size={18} />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="اسم المقطع أو القناة…"
          aria-label="كلمات البحث"
        />
        <button type="submit" className="btn primary small" disabled={loading}>
          {loading ? <Spinner size={16} /> : 'بحث'}
        </button>
      </form>

      {error && (
        <div className="notice is-error">
          <Icon name="alert" size={17} />
          <span>{error}</span>
        </div>
      )}

      {loading && !items.length && (
        <div className="skeleton-list" aria-hidden="true">
          {Array.from({ length: 5 }).map((_, index) => (
            <div className="skeleton-row" key={index}>
              <span className="skeleton-thumb" />
              <span className="skeleton-lines">
                <i />
                <i />
              </span>
            </div>
          ))}
        </div>
      )}

      {!loading && !items.length && searched && !error && (
        <div className="empty">
          <Icon name="search" size={26} />
          <p>لا نتائج لهذا البحث — جرّب كلمات أخرى.</p>
        </div>
      )}

      <div className="results">
        {items.map((item) => (
          <article className="result-card" key={item.id}>
            <div className="thumb">
              <img src={item.thumbnail} alt="" loading="lazy" />
              {item.duration ? <span className="duration-badge">{formatDuration(item.duration)}</span> : null}
            </div>
            <div className="result-body">
              <h3 title={item.title}>{item.title}</h3>
              <p>{item.artist}</p>
            </div>
            <div className="result-actions">
              <button type="button" className="btn small-primary" onClick={() => onCompose(item, 'trim')}>
                <Icon name="scissors" size={15} /> قص
              </button>
              <button
                type="button"
                className="btn small-secondary"
                onClick={() => onCompose(item, 'full')}
                aria-label="تنزيل كامل"
              >
                <Icon name="download" size={16} />
              </button>
            </div>
          </article>
        ))}
      </div>

      {items.length > 0 && (
        <button type="button" className="btn ghost wide" onClick={() => run(query, Math.min(items.length + 18, 40))}>
          عرض المزيد
        </button>
      )}
    </div>
  );
}
