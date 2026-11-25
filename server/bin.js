import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';

function works(bin, flag) {
  try {
    execFileSync(bin, [flag], { stdio: 'ignore', timeout: 8000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function absolutize(bin) {
  if (path.isAbsolute(bin) || bin.includes('/') || bin.includes('\\')) return bin;
  const names = process.platform === 'win32' ? [`${bin}.exe`, bin] : [bin];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const full = path.join(dir, name);
      try {
        if (fs.existsSync(full)) return full;
      } catch {}
    }
  }
  return bin;
}

function resolve(candidates, flag) {
  for (const candidate of candidates.filter(Boolean)) {
    if (works(candidate, flag)) return absolutize(candidate);
  }
  return null;
}

export const YTDLP = resolve([
  process.env.YTDLP_PATH,
  path.join(paths.root, 'bin', 'yt-dlp.exe'),
  path.join(paths.root, 'bin', 'yt-dlp'),
  path.join(paths.root, '..', 'desktop', 'bin', 'yt-dlp.exe'),
  'yt-dlp',
  'yt-dlp.exe',
], '--version');

export const FFMPEG = resolve([
  process.env.FFMPEG_PATH,
  path.join(paths.root, 'bin', 'ffmpeg.exe'),
  path.join(paths.root, 'bin', 'ffmpeg'),
  path.join(paths.root, '..', 'desktop', 'bin', 'ffmpeg.exe'),
  'ffmpeg',
  'ffmpeg.exe',
], '-version');

/** yt-dlp يبحث عن ffmpeg و ffprobe معًا داخل المجلد، فالمجلد المطلق أكثر أمانًا من الاسم المجرد. */
export const FFMPEG_DIR = FFMPEG ? path.dirname(FFMPEG) : null;
