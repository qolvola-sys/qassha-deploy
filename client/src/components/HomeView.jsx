import { useState } from 'react';
import { Icon } from './Icons.jsx';
import { isYoutubeLink } from '../lib/format.js';

export default function HomeView({ limits, onCompose, onSearch, notify }) {
  const [url, setUrl] = useState('');
  const [searchText, setSearchText] = useState('');

  const start = (event) => {
    event.preventDefault();
    const value = url.trim();
    if (!value) {
      notify('الصق رابط مقطع يوتيوب أولًا');
      return;
    }
    if (!isYoutubeLink(value)) {
      notify('روابط YouTube فقط — تأكد من الرابط');
      return;
    }
    onCompose({ url: value });
  };

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return notify('الحافظة فارغة');
      setUrl(text);
      if (!isYoutubeLink(text)) notify('ما لصقته ليس رابط يوتيوب');
    } catch {
      notify('المتصفح منع القراءة من الحافظة — الصق يدويًا');
    }
  };

  return (
    <div className="page home-view">
      <section className="hero">
        <div className="hero-glow" aria-hidden="true" />
        <span className="eyebrow">
          <Icon name="spark" size={14} /> جاهز للقص بدون تطبيقات إضافية
        </span>
        <h1>
          مقطعك،
          <br />
          <em>من اللحظة اللي تبيها.</em>
        </h1>
        <p className="hero-sub">
          الصق رابط YouTube، اختر البداية والنهاية والجودة، ثم نزّل المقطع إلى جوالك.
        </p>

        <form className="paste-bar" onSubmit={start}>
          <div className="paste-field">
            <Icon name="link" size={17} />
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://youtube.com/watch?v=…"
              dir="ltr"
              inputMode="url"
              autoComplete="off"
              spellCheck="false"
              aria-label="رابط يوتيوب"
            />
          </div>
          <button type="button" className="btn ghost paste-btn" onClick={paste}>
            لصق
          </button>
          <button type="submit" className="btn primary">
            قص وتنزيل الآن
          </button>
        </form>

        <p className="hint">
          روابط YouTube فقط · حتى 4K · صوت أو فيديو
          {limits?.maxClipSeconds ? ` · حتى ${Math.round(limits.maxClipSeconds / 60)} دقيقة للمقطع` : ''}
        </p>
      </section>

      <form
        className="search-teaser"
        onSubmit={(event) => {
          event.preventDefault();
          const value = searchText.trim();
          if (value.length < 2) return notify('اكتب كلمتين على الأقل للبحث');
          onSearch(value);
        }}
      >
        <Icon name="search" size={18} />
        <input
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          placeholder="أو ابحث عن مقطع بالاسم…"
          aria-label="بحث في يوتيوب"
        />
        <button type="submit" className="btn subtle" aria-label="بحث">
          <Icon name="chevron" size={16} />
        </button>
      </form>

      <section className="features">
        <article className="feature">
          <span className="feature-icon">
            <Icon name="scissors" size={19} />
          </span>
          <h3>قص بالثانية</h3>
          <p>مقبضان واضحان واختصارات سريعة للمدد.</p>
        </article>
        <article className="feature">
          <span className="feature-icon">
            <Icon name="play" size={19} />
          </span>
          <h3>معاينة وحفظ</h3>
          <p>شاهد الناتج ثم نزّله أو شاركه مباشرة.</p>
        </article>
        <article className="feature">
          <span className="feature-icon">
            <Icon name="clock" size={19} />
          </span>
          <h3>طابور ذكي</h3>
          <p>تابع التقدم وألغِ المهمة في أي وقت.</p>
        </article>
      </section>

      <p className="footnote">
        تتم المعالجة على الخادم ويحتاج الموقع إلى اتصال بالإنترنت. يمكنك تنزيل الناتج على جهازك بعد
        اكتماله. استخدم الموقع للمحتوى الذي تملكه أو المسموح لك بتنزيله فقط.
      </p>
    </div>
  );
}
