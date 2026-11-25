import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { Icon, Spinner } from './Icons.jsx';
import { QUALITIES, qualityInfo } from '../lib/format.js';

export default function SettingsDialog({ settings, config, onClose, onSaved, notify }) {
  const [defaultQuality, setDefaultQuality] = useState(settings?.defaultQuality || 'audio');
  const [saveThumbnails, setSaveThumbnails] = useState(settings?.saveThumbnails !== false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDefaultQuality(settings?.defaultQuality || 'audio');
    setSaveThumbnails(settings?.saveThumbnails !== false);
  }, [settings]);

  const save = async () => {
    setBusy(true);
    try {
      const data = await api.saveSettings({ defaultQuality, saveThumbnails });
      onSaved(data.values);
      notify('تم حفظ الإعدادات');
      onClose();
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="sheet dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="sheet-head">
          <div>
            <span className="eyebrow">
              <Icon name="settings" size={14} /> الإعدادات
            </span>
            <h2 id="settings-title">تفضيلاتك</h2>
            <p>تُحفظ على الخادم وتُستخدم في كل أجهزتك.</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="إغلاق">
            <Icon name="close" size={20} />
          </button>
        </header>

        <div className="setting-block">
          <label className="section-label" htmlFor="default-quality">
            الجودة الافتراضية
          </label>
          <select id="default-quality" value={defaultQuality} onChange={(event) => setDefaultQuality(event.target.value)}>
            {QUALITIES.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label} — {entry.hint}
              </option>
            ))}
          </select>
          <p className="setting-hint">تُبرز هذه الجودة عند فتح نافذة القص.</p>
        </div>

        <div className="setting-block row">
          <div>
            <span className="section-label">حفظ الصور المصغّرة</span>
            <p className="setting-hint">يحتفظ بصورة المقطع محليًا لعرض أسرع في المكتبة.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={saveThumbnails}
            className={`switch ${saveThumbnails ? 'is-on' : ''}`}
            onClick={() => setSaveThumbnails((value) => !value)}
          >
            <span />
          </button>
        </div>

        {config && (
          <div className="server-info">
            <h3>الخادم</h3>
            <ul>
              <li>
                <span>النسخة</span>
                <strong>{config.version}</strong>
              </li>
              <li>
                <span>تنزيلات متزامنة</span>
                <strong>{config.limits?.maxConcurrent}</strong>
              </li>
              <li>
                <span>أقصى مدة مقطع</span>
                <strong>{Math.round((config.limits?.maxClipSeconds || 0) / 60)} دقيقة</strong>
              </li>
              <li>
                <span>أقصى حجم ملف</span>
                <strong>{config.limits?.maxFileMb} م.ب</strong>
              </li>
              <li>
                <span>الجودة الافتراضية</span>
                <strong>{qualityInfo(settings?.defaultQuality).label}</strong>
              </li>
            </ul>
          </div>
        )}

        <button type="button" className="btn primary wide" onClick={save} disabled={busy}>
          {busy ? <Spinner size={16} /> : <Icon name="check" size={16} />} حفظ الإعدادات
        </button>
      </section>
    </div>
  );
}
