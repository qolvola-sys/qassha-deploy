import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { paths, limits, mediaTtlMinutes } from './config.js';
import { FFMPEG, YTDLP } from './bin.js';
import {
  buildDownloadArgs,
  downloadClients,
  friendlyError,
  isBlockingError,
  isYoutubeUrl,
  liveUrls,
  noteClient,
  QUALITY_KEYS,
  youtubeId,
  proxiedThumb,
} from './ytdlp.js';
import * as library from './library.js';
import { sign } from './links.js';

const jobs = new Map();
const queue = [];
let running = 0;

const MEDIA_TYPES = {
  mp4: 'video/mp4',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  aac: 'audio/aac',
};

function isActive(job) {
  return job.state === 'queued' || job.state === 'downloading' || job.state === 'processing';
}

export function queuePosition(job) {
  if (job.state !== 'queued') return 0;
  const index = queue.indexOf(job);
  return index < 0 ? 0 : index + 1;
}

export function publicJob(job) {
  return {
    id: job.id,
    url: job.url,
    title: job.title,
    artist: job.artist,
    thumbnail: job.thumbnail,
    quality: job.quality,
    kind: job.kind,
    duration: job.duration,
    trimStart: job.trimStart,
    trimEnd: job.trimEnd,
    state: job.state,
    stage: job.stage,
    progress: Math.round(job.progress * 10) / 10,
    speed: job.speed,
    eta: job.eta,
    size: job.size,
    error: job.error,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
    queuePosition: queuePosition(job),
    live: Boolean(job.live),
    liveSeconds: job.liveSeconds || null,
    song: job.song || null,
    streamUrl: job.song && !job.song.expired ? streamUrl(job.song.id) : null,
    downloadUrl: job.song && !job.song.expired ? downloadUrl(job.song.id) : null,
  };
}

export function downloadUrl(id) {
  return `/api/file/${id}?k=${sign(id)}`;
}

export function streamUrl(id) {
  return `/api/stream/${id}?k=${sign(id)}`;
}

function owned(uid) {
  return [...jobs.values()].filter((job) => job.owner === String(uid || ''));
}

export function list(uid) {
  return owned(uid)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(publicJob);
}

export function get(uid, id) {
  const job = jobs.get(id);
  return job && job.owner === String(uid || '') ? publicJob(job) : null;
}

export function activeCount() {
  return [...jobs.values()].filter(isActive).length;
}

export function create(input, owner = '') {
  if (!YTDLP) throw Object.assign(new Error('أداة yt-dlp غير مثبّتة على الخادم — شغّل الخادم بعد تثبيتها'), { status: 503 });
  const url = String(input?.url || '').trim();
  if (!isYoutubeUrl(url)) throw Object.assign(new Error('روابط YouTube فقط'), { status: 400 });

  const quality = String(input?.quality || 'audio');
  if (!QUALITY_KEYS.has(quality)) throw Object.assign(new Error('جودة غير معروفة'), { status: 400 });

  const duration = Number(input?.duration) || 0;
  // البث المباشر ليس له مدة معروفة، ويُسجَّل بمدة يختارها المستخدم بدلًا منها.
  const live = Boolean(input?.live);
  const liveSeconds = live
    ? Math.min(Math.max(Math.round(Number(input?.liveSeconds) || 60), 10), limits.maxLiveSeconds)
    : null;
  if (!live && duration > limits.maxSourceSeconds) {
    throw Object.assign(new Error('مدة المصدر أكبر من الحد المسموح على هذا الخادم'), { status: 400 });
  }

  let trimStart = null;
  let trimEnd = null;
  if (!live && input?.start != null && input?.end != null) {
    trimStart = Math.max(0, Math.round(Number(input.start)));
    trimEnd = Math.round(Number(input.end));
    if (!Number.isFinite(trimStart) || !Number.isFinite(trimEnd) || trimEnd <= trimStart) {
      throw Object.assign(new Error('اختر مدة لا تقل عن ثانية'), { status: 400 });
    }
    if (duration && trimEnd > duration + 1) trimEnd = Math.round(duration);
    if (trimEnd - trimStart > limits.maxClipSeconds) {
      throw Object.assign(new Error('المقطع المحدد أطول من الحد المسموح'), { status: 400 });
    }
  }

  const mine = owned(owner);
  if (mine.length > limits.maxQueue) {
    for (const job of mine.sort((a, b) => a.createdAt - b.createdAt)) {
      if (mine.length <= limits.maxQueue) break;
      if (isActive(job)) continue;
      jobs.delete(job.id);
    }
  }

  const id = randomUUID();
  const videoId = youtubeId(url);
  const job = {
    id,
    owner: String(owner || ''),
    url,
    quality,
    kind: quality === 'audio' ? 'audio' : 'video',
    title: String(input?.title || 'مقطع يوتيوب').slice(0, 200),
    artist: String(input?.artist || 'YouTube').slice(0, 120),
    thumbnail: String(input?.thumbnail || (videoId ? proxiedThumb(videoId) : '')),
    duration: Math.round(duration) || null,
    live,
    liveSeconds,
    trimStart,
    trimEnd,
    state: 'queued',
    stage: 'queued',
    progress: 0,
    speed: null,
    eta: null,
    size: 0,
    error: null,
    createdAt: Date.now(),
    startedAt: null,
    finishedAt: null,
    song: null,
    child: null,
    dir: path.join(paths.tmp, id),
    buffer: '',
  };

  jobs.set(id, job);
  queue.push(job);
  console.log(`[jobs] queued ${id.slice(0, 8)} ${quality} ${trimStart != null ? `${trimStart}-${trimEnd}` : 'full'}`);
  pump();
  return publicJob(job);
}

export function cancel(uid, id) {
  const job = jobs.get(id);
  if (!job || job.owner !== String(uid || '')) return null;
  if (!isActive(job)) return publicJob(job);

  if (job.state === 'queued') {
    const index = queue.indexOf(job);
    if (index >= 0) queue.splice(index, 1);
    job.state = 'canceled';
    job.stage = 'canceled';
    job.finishedAt = Date.now();
    cleanup(job);
    return publicJob(job);
  }

  job.state = 'canceled';
  job.stage = 'canceled';
  job.finishedAt = Date.now();
  kill(job);
  return publicJob(job);
}

function kill(job) {
  const child = job.child;
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
  } catch {}
}

function cleanup(job) {
  fsp.rm(job.dir, { recursive: true, force: true }).catch(() => {});
}

function pump() {
  while (running < limits.maxConcurrent && queue.length) {
    const job = queue.shift();
    if (!job || job.state !== 'queued') continue;
    start(job);
  }
}

function finish() {
  running = Math.max(0, running - 1);
  pump();
}

function parseLine(job, line) {
  const text = line.trim();
  if (!text) return;

  const progress =
    /^\[download\]\s+([\d.]+)%\s+of\s+~?\s*([\d.]+)([KMG])iB(?:\s+at\s+([\d.]+)([KMG])iB\/s)?(?:\s+(?:ETA\s+([\d:]+)|in\s+([\d:]+)))?/.exec(
      text,
    );
  if (progress) {
    const scale = { K: 1e3, M: 1e6, G: 1e9 };
    job.state = 'downloading';
    job.stage = 'downloading';
    job.progress = Math.max(job.progress, Math.min(99.5, Number(progress[1])));
    job.size = Math.round(Number(progress[2]) * (scale[progress[3]] || 1));
    job.speed = progress[4] ? Number(progress[4]) * (scale[progress[5]] || 1) : null;
    job.eta = progress[6] && progress[6] !== 'Unknown' ? progress[6] : null;
    return;
  }

  if (/^\[download\]\s+Destination/.test(text)) {
    job.stage = 'downloading';
    return;
  }

  if (/^\[(Merger|FixupM3u8|VideoConvertor|VideoRemuxer)\]/i.test(text)) {
    job.state = 'processing';
    job.stage = 'merging';
    job.progress = Math.max(job.progress, 99.6);
    job.speed = null;
    job.eta = null;
    return;
  }

  if (/^\[ExtractAudio\]/i.test(text)) {
    job.state = 'processing';
    job.stage = 'converting';
    job.progress = Math.max(job.progress, 99.7);
    job.speed = null;
    job.eta = null;
  }
}

function consume(job, chunk) {
  job.buffer += chunk;
  const parts = job.buffer.split(/\r\n|\n|\r/);
  job.buffer = parts.pop() || '';
  for (const part of parts) parseLine(job, part);
}

async function start(job) {
  running += 1;
  job.state = 'downloading';
  job.stage = 'downloading';
  job.startedAt = Date.now();
  job.progress = 0.5;

  await fsp.mkdir(job.dir, { recursive: true });

  if (job.live) {
    recordLive(job);
    return;
  }

  const template = path.join(job.dir, `output.%(ext)s`);
  // عميل يوتيوب قد يُحجب بينما يعمل غيره، فنحاول بعميلين قبل إعلان الفشل.
  const clients = downloadClients(2);
  let attempt = 0;

  const launch = () => {
    const client = clients[attempt];
    const args = buildDownloadArgs(job, template, client);

    const child = spawn(YTDLP, args, { windowsHide: true });
    job.child = child;

    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      job.state = 'error';
      job.error = 'انتهت مهلة التنزيل — جرّب مقطعًا أقصر أو جودة أقل';
      kill(job);
      cleanup(job);
      finish();
    }, limits.jobTimeoutMs);

    child.stdout.on('data', (chunk) => consume(job, chunk.toString()));
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-6000);
      if (/\[(Merger|ExtractAudio|FixupM3u8|VideoConvertor)/i.test(chunk.toString())) {
        job.state = 'processing';
        job.stage = 'merging';
        job.progress = Math.max(job.progress, 99.6);
      }
    });

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      job.state = 'error';
      job.error = friendlyError(error.message);
      cleanup(job);
      finish();
    });

    child.on('close', async (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      job.child = null;

      if (job.state === 'canceled') {
        cleanup(job);
        finish();
        return;
      }

      if (code !== 0) {
        const canRetry = attempt + 1 < clients.length && isBlockingError(stderr) && job.state !== 'canceled';
        if (canRetry) {
          attempt += 1;
          job.stage = 'downloading';
          job.progress = 0.5;
          job.state = 'downloading';
          console.warn(`[jobs] retry ${job.id.slice(0, 8)} with client ${clients[attempt]}`);
          launch();
          return;
        }
        job.state = 'error';
        job.error = friendlyError(stderr);
        job.finishedAt = Date.now();
        cleanup(job);
        console.error(`[jobs] failed ${job.id.slice(0, 8)}: ${job.error}`);
        finish();
        return;
      }

      noteClient(client);

      try {
        await finalize(job);
        job.state = 'done';
        job.stage = 'finished';
        job.progress = 100;
        job.speed = null;
        job.eta = null;
        job.finishedAt = Date.now();
        console.log(`[jobs] done ${job.id.slice(0, 8)} ${Math.round((job.size || 0) / 1048576)}MB`);
      } catch (error) {
        job.state = 'error';
        job.error = error.message || 'تعذّر تجهيز الملف';
        cleanup(job);
      } finally {
        finish();
      }
    });
  };

  launch();
}

/*
 * تسجيل بث مباشر: البث ليس ملفًا جاهزًا بل قائمة HLS تتجدد. نأخذ روابط المسارات
 * من yt-dlp ثم يسجّل ffmpeg المدة المطلوبة بنسخ المسارات كما هي (بلا إعادة ترميز)،
 * أي بسرعة الزمن الحقيقي تقريبًا ويبقى الفيديو H.264 متوافقًا مع الهواتف.
 */
function recordArgs(job, video, audio, target) {
  const audioOnly = job.kind === 'audio';
  const source = audioOnly ? audio || video : video || audio;
  if (!source) throw new Error('تعذّر قراءة البث المباشر — تأكد أن البث يعمل الآن');

  const seconds = String(job.liveSeconds);
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats'];
  args.push('-t', seconds, '-i', source);
  if (!audioOnly && video && audio) args.push('-t', seconds, '-i', audio);
  if (audioOnly) {
    args.push('-vn', '-c', 'copy', '-movflags', '+faststart', target);
  } else {
    args.push('-map', '0:v:0');
    args.push('-map', video && audio ? '1:a:0' : '0:a:0?');
    args.push('-c', 'copy', '-movflags', '+faststart', target);
  }
  return args;
}

function spawnRecord(job, args, target) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    job.child = child;
    let stderr = '';
    let settled = false;

    // التسجيل يسير بالزمن الحقيقي، فالتقدم = الزمن المنقضي من المدة المختارة.
    const startedAt = Date.now();
    const ticker = setInterval(() => {
      if (!job.liveSeconds) return;
      const elapsed = (Date.now() - startedAt) / 1000;
      job.progress = Math.max(1, Math.min(99, (elapsed / job.liveSeconds) * 100));
      const left = Math.max(0, job.liveSeconds - elapsed);
      job.eta = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(Math.round(left % 60)).padStart(2, '0')}`;
    }, 1000);

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      clearInterval(ticker);
      job.state = 'error';
      job.error = 'انتهت مهلة التسجيل — جرّب مدة أقصر';
      kill(job);
      reject(new Error(job.error));
    }, (job.liveSeconds + 300) * 1000);

    child.stdout.resume();
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(ticker);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(ticker);
      job.child = null;
      if (code === 0) {
        resolve(target);
        return;
      }
      reject(new Error(stderr.trim().slice(0, 200) || `ffmpeg exited with ${code}`));
    });
  });
}

async function recordLive(job) {
  try {
    if (!FFMPEG) throw new Error('ffmpeg غير مثبّت على الخادم');
    job.stage = 'preparing';
    const { video, audio } = await liveUrls(job.url, job.quality);
    if (job.state === 'canceled') {
      cleanup(job);
      finish();
      return;
    }

    const target = path.join(job.dir, job.kind === 'audio' ? 'rec.m4a' : 'rec.mp4');
    job.state = 'downloading';
    job.stage = 'recording';
    job.progress = 1;

    await spawnRecord(job, recordArgs(job, video, audio, target), target);

    if (job.state === 'canceled') {
      cleanup(job);
      finish();
      return;
    }
    if (!fs.existsSync(target)) throw new Error('لم يُسجَّل أي جزء من البث — أعد المحاولة');

    job.duration = job.liveSeconds;
    job.state = 'processing';
    job.stage = 'finalizing';
    job.progress = 99.5;
    job.speed = null;
    job.eta = null;

    await finalize(job);
    job.state = 'done';
    job.stage = 'finished';
    job.progress = 100;
    job.finishedAt = Date.now();
    console.log(`[jobs] live done ${job.id.slice(0, 8)} ${Math.round((job.size || 0) / 1048576)}MB`);
    finish();
  } catch (error) {
    if (job.state === 'canceled') {
      cleanup(job);
      finish();
      return;
    }
    job.state = 'error';
    job.error = error.message || 'تعذّر تسجيل البث المباشر';
    job.finishedAt = Date.now();
    cleanup(job);
    console.error(`[jobs] live failed ${job.id.slice(0, 8)}: ${job.error}`);
    finish();
  }
}

function runFfmpeg(args, { timeout = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!FFMPEG) {
      reject(new Error('ffmpeg غير مثبّت على الخادم'));
      return;
    }
    const child = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true });
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGKILL');
      } catch {}
      reject(new Error('انتهت مهلة تحويل الملف'));
    }, timeout);
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `ffmpeg exited with ${code}`));
    });
  });
}

/*
 * يقرأ ترميز المسارات من ffmpeg نفسه: يوتيوب يضع AV1/VP9 داخل mp4 أحيانًا،
 * والآيفون لا يفكّها فتظهر الشاشة سوداء بلا صورة.
 */
function probeStreams(file) {
  return new Promise((resolve) => {
    if (!FFMPEG) return resolve({ video: '', audio: '' });
    const child = spawn(FFMPEG, ['-hide_banner', '-i', file], { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-20000);
    });
    child.on('error', () => resolve({ video: '', audio: '' }));
    child.on('close', () => {
      const v = /Stream #\S+.*?: Video: ([a-zA-Z0-9_]+)/.exec(stderr);
      const a = /Stream #\S+.*?: Audio: ([a-zA-Z0-9_]+)/.exec(stderr);
      resolve({ video: (v?.[1] || '').toLowerCase(), audio: (a?.[1] || '').toLowerCase() });
    });
  });
}

/*
 * يوتيوب يقدّم الفيديو غالبًا داخل webm (VP9/AV1)؛ لذلك لا يكفي --merge-output-format
 * وحده: إن خرج الملف بغير صيغة mp4 نعيد صياغته داخل حاوية MP4.
 * أولًا بنسخ المسارات كما هي (سريع جدًا وبلا فقدان جودة)، وإن رفضها ffmpeg
 * نعيد الترميز إلى H.264 + AAC حتى يُفتح على كل الهواتف.
 */
async function ensureMp4(source, dir, { transcode = false } = {}) {
  // لا نستخدم output.mp4: yt-dlp يسمّي ملفه الناتج بهذا الاسم، فيرفض ffmpeg الكتابة فوق مدخله.
  const target = path.join(dir, 'normalized.mp4');
  const common = ['-i', source, '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn', '-movflags', '+faststart'];
  try {
    if (transcode) throw new Error('needs transcode');
    await runFfmpeg([...common, '-c', 'copy', target]);
    return target;
  } catch {
    await runFfmpeg([
      ...common,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      target,
    ]);
    return target;
  }
}

async function finalize(job) {
  const owner = job.owner;
  const entries = await fsp.readdir(job.dir);
  const files = entries.filter((name) => !name.endsWith('.part') && !name.endsWith('.ytdl'));
  if (!files.length) throw new Error('لم يُنتج التنزيل ملفًا — جرّب جودة أخرى');

  const stats = await Promise.all(
    files.map(async (name) => {
      const full = path.join(job.dir, name);
      const stat = await fsp.stat(full);
      return { name, full, size: stat.size };
    }),
  );
  stats.sort((a, b) => b.size - a.size);
  let chosen = stats[0];
  let ext = path.extname(chosen.name).slice(1).toLowerCase() || 'mp4';

  // الفيديو يُسلَّم دائمًا MP4 بترميز H.264 + AAC مع faststart:
  // AV1/VP9 لا يفتح على آيفون، وfaststart يجعل المعاينة والصور المصغّرة تظهر فورًا.
  if (job.kind === 'video') {
    try {
      const codecs = await probeStreams(chosen.full);
      const transcode =
        (codecs.video && !/^(h264|avc1)$/.test(codecs.video)) || (codecs.audio && !/^(aac|mp3)$/.test(codecs.audio));
      if (transcode) job.stage = 'converting';
      const converted = await ensureMp4(chosen.full, job.dir, { transcode });
      const stat = await fsp.stat(converted);
      chosen = { name: path.basename(converted), full: converted, size: stat.size };
      ext = 'mp4';
    } catch (error) {
      console.error(`[jobs] mp4 ${job.id.slice(0, 8)}: ${error.message}`);
    }
  }

  if (job.live && chosen.size > limits.maxFileMb * 1024 * 1024) {
    throw new Error('حجم التسجيل أكبر من الحد المسموح — قلّل المدة أو الجودة');
  }

  const target = path.join(paths.media, `${job.id}.${ext}`);

  await fsp.rename(chosen.full, target);
  cleanup(job);

  const song = {
    id: job.id,
    url: job.url,
    title: job.title,
    artist: job.artist,
    thumbnail: job.thumbnail,
    kind: job.kind,
    quality: job.quality,
    live: Boolean(job.live),
    size: chosen.size,
    duration: job.trimStart != null ? Math.round(job.trimEnd - job.trimStart) : job.duration || 0,
    sourceDuration: job.duration || null,
    trimStart: job.trimStart,
    trimEnd: job.trimEnd,
    file: `${job.id}.${ext}`,
    ext,
    mime: MEDIA_TYPES[ext] || 'application/octet-stream',
    addedAt: Date.now(),
    expiresAt: Date.now() + mediaTtlMinutes * 60 * 1000,
    expired: false,
    favorite: false,
  };

  if (library.settings().saveThumbnails && job.thumbnail) {
    const art = await saveThumbnail(job);
    if (art) song.thumbnail = art;
  }

  job.size = chosen.size;
  job.song = library.add(owner, song);
  return song;
}

async function saveThumbnail(job) {
  try {
    let source = job.thumbnail;
    if (source.startsWith('/api/thumb?url=')) {
      source = decodeURIComponent(source.slice('/api/thumb?url='.length));
    }
    if (!/^https:\/\//.test(source)) return null;
    const res = await fetch(source, { headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > 3_000_000) return null;
    const ext = /webp/.test(res.headers.get('content-type') || '') ? 'webp' : 'jpg';
    fs.writeFileSync(path.join(paths.media, `${job.id}.art.${ext}`), buffer);
    return `/api/art/${job.id}?k=${sign(job.id)}`;
  } catch {
    return null;
  }
}

export function mediaPath(song) {
  const full = path.join(paths.media, song.file);
  return fs.existsSync(full) ? full : null;
}

export function artPath(song) {
  for (const ext of ['jpg', 'webp', 'png']) {
    const full = path.join(paths.media, `${song.id}.art.${ext}`);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

export function removeSongFile(song) {
  try {
    if (song.file) fs.rmSync(path.join(paths.media, song.file), { force: true });
    for (const ext of ['jpg', 'webp', 'png']) {
      fs.rmSync(path.join(paths.media, `${song.id}.art.${ext}`), { force: true });
    }
  } catch {}
}

/* لا نحتفظ بأي مقطع: كل ملف ينتهي أجله يُحذف من القرص. */
function sweep() {
  const now = Date.now();
  for (const { uid, song } of library.allSongs()) {
    if (song.expired) continue;
    if (song.expiresAt && song.expiresAt > now) continue;
    removeSongFile(song);
    library.markExpired(uid, song.id);
  }
}

setInterval(sweep, 30_000).unref();

export function sweepNow() {
  sweep();
}

function wipeMedia() {
  try {
    for (const name of fs.readdirSync(paths.media)) {
      fs.rmSync(path.join(paths.media, name), { recursive: true, force: true });
    }
  } catch {}
  try {
    fs.mkdirSync(paths.tmp, { recursive: true });
  } catch {}
}

/* عند كل تشغيل نبدأ بصفر ملفات: ما نزّله أحد قبل إعادة التشغيل لم يعد موجودًا. */
export function resetOnBoot() {
  wipeMedia();
  for (const { uid, song } of library.allSongs()) {
    if (!song.expired) library.markExpired(uid, song.id);
  }
  library.flushSync();
}

export function shutdown() {
  sweep();
  for (const job of jobs.values()) {
    if (isActive(job)) {
      job.state = 'error';
      job.error = 'أُعيد تشغيل الخادم';
      kill(job);
    }
  }
  wipeMedia();
}
