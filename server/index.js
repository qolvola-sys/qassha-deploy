import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import compression from 'compression';
import { appInfo, limits, paths, port } from './config.js';
import { FFMPEG, YTDLP } from './bin.js';
import { isYoutubeUrl, probe, proxiedThumb, search, ytdlpInfo } from './ytdlp.js';
import * as jobs from './jobs.js';
import * as library from './library.js';
import { verify } from './links.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(compression());
app.use(express.json({ limit: '128kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
      "connect-src 'self'",
      "font-src 'self' data:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  );
  next();
});

/*
 * كل زائر مستقل: معرّف عشوائي في كوكي httpOnly، وكل المهام والمكتبة
 * مرتبطة به. لا أسماء ولا حسابات ولا رؤية لما نزّله غيرك.
 */
const UID_RE = /^[a-f0-9]{32}$/;

app.use((req, res, next) => {
  const existing = readCookie(req, 'qassha_uid');
  const uid = UID_RE.test(existing) ? existing : crypto.randomBytes(16).toString('hex');
  req.uid = uid;
  if (uid !== existing) {
    res.cookie('qassha_uid', uid, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: 1000 * 60 * 60 * 24 * 365,
      path: '/',
    });
  }
  next();
});

const wrap = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

/* ---------------------------------------------------------------- rate limit */

const buckets = new Map();

function rateLimit(name, max, windowMs) {
  return (req, res, next) => {
    const key = `${name}:${req.ip || 'local'}`;
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || now > bucket.reset) {
      buckets.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.reset - now) / 1000)));
      return res.status(429).json({ error: 'طلبات كثيرة في وقت قصير — انتظر لحظة ثم أعد المحاولة' });
    }
    next();
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (now > bucket.reset) buckets.delete(key);
}, 60_000).unref();

/* ------------------------------------------------------------------- session */

const password = process.env.APP_PASSWORD || '';
const sessionToken = password
  ? crypto.createHash('sha256').update(`qassha:${password}`).digest('hex')
  : '';

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

function isAuthed(req) {
  if (!password) return true;
  return readCookie(req, 'qassha_session') === sessionToken;
}

app.use('/api', (req, res, next) => {
  if (!sessionToken) return next();
  if (req.path === '/config' || req.path === '/session' || req.path === '/health') return next();
  if (isAuthed(req)) return next();
  res.status(401).json({ error: 'سجّل الدخول للمتابعة' });
});

app.post(
  '/api/session',
  rateLimit('session', 20, 60_000),
  wrap(async (req, res) => {
    if (!password) return res.json({ ok: true, authRequired: false });
    const given = String(req.body?.password || '');
    const a = Buffer.from(crypto.createHash('sha256').update(given).digest('hex'));
    const b = Buffer.from(sessionToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'كلمة المرور غير صحيحة' });
    }
    res.cookie('qassha_session', sessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: 1000 * 60 * 60 * 24 * 30,
      path: '/',
    });
    res.json({ ok: true });
  }),
);

app.delete('/api/session', (req, res) => {
  res.clearCookie('qassha_session', { path: '/' });
  res.json({ ok: true });
});

/* -------------------------------------------------------------------- config */

app.get('/api/config', (req, res) => {
  res.json({ ...appInfo, limits, settings: library.settings(req.uid) });
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    uptime: Math.round(process.uptime()),
    active: jobs.activeCount(),
    tools: { ytdlp: Boolean(YTDLP), ffmpeg: Boolean(FFMPEG) },
    youtube: ytdlpInfo(),
  });
});

/* -------------------------------------------------------------------- search */

app.post(
  '/api/search',
  rateLimit('search', 40, 60_000),
  wrap(async (req, res) => {
    const query = String(req.body?.q || '').trim();
    if (query.length < 2) return res.status(400).json({ error: 'اكتب كلمة أو أكثر للبحث' });
    if (query.length > 160) return res.status(400).json({ error: 'نص البحث طويل جدًا' });
    const data = await search(query, req.body?.limit ?? 18);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.json(data);
  }),
);

/* ------------------------------------------------------------------- formats */

app.post(
  '/api/formats',
  rateLimit('formats', 60, 60_000),
  wrap(async (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (!isYoutubeUrl(url)) return res.status(400).json({ error: 'روابط YouTube فقط' });
    const data = await probe(url);
    res.json(data);
  }),
);

/* ----------------------------------------------------------------- downloads */

app.post(
  '/api/downloads',
  rateLimit('downloads', 30, 60_000),
  wrap(async (req, res) => {
    const job = jobs.create(req.body || {}, req.uid);
    res.status(201).json({ job });
  }),
);

app.get('/api/downloads', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ jobs: jobs.list(req.uid) });
});

app.get('/api/downloads/:id', (req, res) => {
  const job = jobs.get(req.uid, req.params.id);
  if (!job) return res.status(404).json({ error: 'المهمة غير موجودة' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ job });
});

app.post('/api/downloads/:id/cancel', (req, res) => {
  const job = jobs.cancel(req.uid, req.params.id);
  if (!job) return res.status(404).json({ error: 'المهمة غير موجودة' });
  res.json({ job });
});

app.post('/api/downloads/:id/retry', (req, res) => {
  const job = jobs.get(req.uid, req.params.id);
  if (!job) return res.status(404).json({ error: 'المهمة غير موجودة' });
  const next = jobs.create(
    {
      url: job.url,
      quality: job.quality,
      title: job.title,
      artist: job.artist,
      thumbnail: job.thumbnail,
      duration: job.duration,
      live: job.live,
      liveSeconds: job.liveSeconds,
      start: job.trimStart,
      end: job.trimEnd,
    },
    req.uid,
  );
  res.status(201).json({ job: next });
});

/* ------------------------------------------------------------------- library */

/* نضيف لكل مقطع روابطه الموقّعة حتى يعمل التنزيل حتى لو فُتح بلا كوكي. */
function decorate(song) {
  return {
    ...song,
    downloadUrl: song.expired ? null : jobs.downloadUrl(song.id),
    streamUrl: song.expired ? null : jobs.streamUrl(song.id),
  };
}

app.get('/api/library', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    songs: library.songs(req.uid).map(decorate),
    stats: library.stats(req.uid),
    settings: library.settings(req.uid),
  });
});

app.patch('/api/songs/:id', (req, res) => {
  const song = library.patch(req.uid, req.params.id, req.body || {});
  if (!song) return res.status(404).json({ error: 'المقطع غير موجود' });
  res.json({ song });
});

app.delete('/api/songs/:id', (req, res) => {
  const song = library.remove(req.uid, req.params.id);
  if (!song) return res.status(404).json({ error: 'المقطع غير موجود' });
  jobs.removeSongFile(song);
  res.json({ ok: true, stats: library.stats(req.uid) });
});

/* الملف لم يبقَ على الخادم: نعيد تجهيز المقطع من نفس بياناته. */
app.post(
  '/api/songs/:id/refetch',
  rateLimit('downloads', 30, 60_000),
  wrap(async (req, res) => {
    const song = library.get(req.uid, req.params.id);
    if (!song) return res.status(404).json({ error: 'المقطع غير موجود' });
    if (!song.url) return res.status(400).json({ error: 'لا يمكن إعادة تجهيز هذا المقطع — ابحث عنه من جديد' });
    if (song.live) return res.status(400).json({ error: 'تسجيل البث المباشر لا يُعاد تجهيزه — سجّله من جديد' });
    library.remove(req.uid, song.id);
    const job = jobs.create(
      {
        url: song.url,
        quality: song.quality,
        title: song.title,
        artist: song.artist,
        thumbnail: song.thumbnail,
        duration: song.sourceDuration || song.duration,
        live: Boolean(song.live),
        start: song.trimStart,
        end: song.trimEnd,
      },
      req.uid,
    );
    res.status(201).json({ job });
  }),
);

app.get('/api/settings', (req, res) => {
  res.json({ values: library.settings(req.uid) });
});

app.put('/api/settings', (req, res) => {
  res.json({ values: library.updateSettings(req.uid, req.body || {}) });
});

/* -------------------------------------------------------------------- assets */

const IMAGE_HOSTS = new Set([
  'i.ytimg.com',
  'img.youtube.com',
  'yt3.ggpht.com',
  'yt4.ggpht.com',
  'lh3.googleusercontent.com',
]);

const thumbCache = new Map();
const THUMB_CACHE_MAX = 400;

app.get(
  '/api/thumb',
  wrap(async (req, res) => {
    const raw = String(req.query.url || '');
    let target;
    try {
      target = new URL(raw);
    } catch {
      return res.status(400).json({ error: 'رابط صورة غير صالح' });
    }
    if (target.protocol !== 'https:' || !IMAGE_HOSTS.has(target.hostname)) {
      return res.status(400).json({ error: 'رابط صورة غير مسموح' });
    }

    const key = target.href;
    const hit = thumbCache.get(key);
    if (hit) {
      res.setHeader('Content-Type', hit.type);
      res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      return res.end(hit.body);
    }

    const upstream = await fetch(key, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; qassha/1.0)', accept: 'image/*' },
      redirect: 'follow',
    });
    if (!upstream.ok) return res.status(404).json({ error: 'تعذّر جلب الصورة' });

    const type = upstream.headers.get('content-type') || 'image/jpeg';
    if (!type.startsWith('image/')) return res.status(415).json({ error: 'محتوى غير مدعوم' });

    const body = Buffer.from(await upstream.arrayBuffer());
    if (body.length > 4_000_000) return res.status(413).json({ error: 'الصورة كبيرة جدًا' });

    thumbCache.set(key, { type, body });
    while (thumbCache.size > THUMB_CACHE_MAX) thumbCache.delete(thumbCache.keys().next().value);

    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.end(body);
  }),
);

app.get('/api/art/:id', (req, res) => {
  const song = songFor(req);
  if (!song) return res.status(404).end();
  const file = jobs.artPath(song);
  if (!file) return res.status(404).end();
  res.setHeader('Content-Type', file.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  fs.createReadStream(file).pipe(res);
});

function disposition(name, inline, ext) {
  const ascii = `qassha-${Date.now().toString(36)}.${ext || 'bin'}`;
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/*
 * المقطع يُحدَّد بالكوكي، وإن جاء الطلب بلا كوكي (مدير تنزيل على الهاتف)
 * يكفي التوقيع الموجود في الرابط لتنزيله.
 */
function songFor(req) {
  const own = library.get(req.uid, req.params.id);
  if (own) return own;
  if (verify(req.params.id, req.query.k)) return library.find(req.params.id);
  return null;
}

function safeName(song, ext) {
  const base = `${song.title} - ${song.artist}`.replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${(base || 'qassha').slice(0, 80)}.${ext}`;
}

/* خطأ الملف نصّ عربي مقروء — لا JSON يُحفظ على الهاتف باسم «….mp4.json». */
function fileGone(res) {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(410).send('انتهت صلاحية هذا الملف على الخادم — أعد تجهيز المقطع من التطبيق ثم نزّله.');
}

function notMine(res) {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(404).send('هذا الرابط لا يخصّك أو لم يعد موجودًا — افتح التطبيق ونزّل المقطع من جديد.');
}

function sendMedia(req, res, song, inline) {
  const file = jobs.mediaPath(song);
  if (!file) return fileGone(res);
  const stat = fs.statSync(file);
  const name = safeName(song, song.ext);

  res.setHeader('Content-Type', song.mime || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', inline ? 'private, no-cache' : 'private, no-store');
  res.setHeader('Content-Disposition', disposition(name, inline, song.ext));

  const streamOut = (options, complete) => {
    // بعد اكتمال التنزيل يُحذف الملف من الخادم نهائيًا.
    if (!inline && complete) {
      // حذف مؤجل دقيقتين: يعطي فرصة لإعادة المحاولة إن انقطع التنزيل أو نُقر زرّان.
      res.on('finish', () => {
        const timer = setTimeout(() => {
          jobs.removeSongFile(song);
          library.markExpired(req.uid, song.id);
        }, 120_000);
        timer.unref?.();
      });
    }
    const stream = fs.createReadStream(file, options);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  };

  const range = req.headers.range;
  if (!range) {
    res.setHeader('Content-Length', stat.size);
    return streamOut({}, true);
  }

  const match = /bytes=(\d*)-(\d*)/.exec(range);
  if (!match) {
    res.setHeader('Content-Range', `bytes */${stat.size}`);
    return res.status(416).end();
  }
  let start = match[1] ? Number(match[1]) : 0;
  let end = match[2] ? Number(match[2]) : stat.size - 1;
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stat.size) {
    res.setHeader('Content-Range', `bytes */${stat.size}`);
    return res.status(416).end();
  }
  end = Math.min(end, stat.size - 1);

  res.status(206);
  res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
  res.setHeader('Content-Length', end - start + 1);
  streamOut({ start, end });
}

// فحص سريع قبل التنزيل: يؤكد وجود الملف دون حذفه.
app.head('/api/file/:id', (req, res) => {
  const song = songFor(req);
  if (!song) return res.status(404).end();
  const file = jobs.mediaPath(song);
  if (!file) return res.status(410).end();
  const stat = fs.statSync(file);
  res.setHeader('Content-Type', song.mime || 'application/octet-stream');
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end();
});

app.get('/api/stream/:id', (req, res) => {
  const song = songFor(req);
  if (!song) return notMine(res);
  sendMedia(req, res, song, true);
});

app.get('/api/file/:id', (req, res) => {
  const song = songFor(req);
  if (!song) return notMine(res);
  sendMedia(req, res, song, false);
});

/* -------------------------------------------------------------------- static */

if (fs.existsSync(paths.dist)) {
  app.use(
    express.static(paths.dist, {
      index: false,
      maxAge: '1h',
      setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
}

let indexHtml = null;
try {
  indexHtml = fs.readFileSync(path.join(paths.dist, 'index.html'), 'utf8');
} catch {
  indexHtml = null;
}

app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
  if (!indexHtml) return res.status(503).json({ error: 'شغّل npm run build أولًا' });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(indexHtml);
});

app.use((req, res) => {
  res.status(404).json({ error: 'المسار غير موجود' });
});

app.use((error, req, res, next) => {
  const status = error.status || 500;
  if (status >= 500) console.error('[api]', req.method, req.originalUrl, error.message);
  const message = status >= 500 ? 'تعذّر إتمام الطلب — أعد المحاولة' : error.message || 'طلب غير صالح';
  if (res.headersSent) return next(error);
  res.status(status).json({ error: message });
});

jobs.resetOnBoot();

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`قصّها — http://localhost:${port}`);
  console.log(`yt-dlp: ${YTDLP || 'غير مثبّت'} | ffmpeg: ${FFMPEG || 'غير مثبّت'}`);
  console.log(`تزامن التنزيل: ${limits.maxConcurrent} مهمة | الطابور: ${limits.maxQueue}`);
});

server.keepAliveTimeout = 75_000;
server.headersTimeout = 80_000;

function stop(signal) {
  console.log(`\n[server] ${signal} — إيقاف`);
  jobs.shutdown();
  library.flushSync();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
