import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const dataDir = path.resolve(process.env.QASSHA_DATA || path.join(root, 'data'));

export const paths = {
  root,
  data: dataDir,
  media: path.join(dataDir, 'media'),
  tmp: path.join(dataDir, 'media', '.tmp'),
  dist: path.join(root, 'dist'),
};

for (const dir of [paths.data, paths.media, paths.tmp]) {
  fs.mkdirSync(dir, { recursive: true });
}

// الملف يبقى على الخادم فقط ريثما يتم تنزيله، ثم يُحذف.
export const mediaTtlMinutes = Math.max(1, Number(process.env.MEDIA_TTL_MINUTES) || 15);

export const limits = {
  maxConcurrent: Math.max(1, Number(process.env.MAX_CONCURRENT) || 4),
  maxQueue: Math.max(1, Number(process.env.MAX_QUEUE) || 60),
  maxClipSeconds: Number(process.env.MAX_CLIP_SECONDS) || 1800,
  maxSourceSeconds: Number(process.env.MAX_SOURCE_SECONDS) || 14400,
  maxFileMb: Number(process.env.MAX_FILE_MB) || 400,
  retentionMinutes: mediaTtlMinutes,
  jobTimeoutMs: Number(process.env.JOB_TIMEOUT_MS) || 30 * 60 * 1000,
  downloadFragments: Math.max(1, Math.min(24, Number(process.env.DOWNLOAD_FRAGMENTS) || 10)),
  // أقصى مدة يمكن تسجيلها من بث مباشر (ثوانٍ). التسجيل يسير بالزمن الحقيقي،
  // فسقف منخفض يحمي الخادم المجاني من ملفات ضخمة ومهام لا تنتهي.
  maxLiveSeconds: Math.max(30, Math.min(1800, Number(process.env.MAX_LIVE_SECONDS) || 600)),
};

export const appInfo = {
  name: 'qassha',
  version: '1.5.0',
  authRequired: Boolean(process.env.APP_PASSWORD),
  retentionMinutes: mediaTtlMinutes,
};

export const port = Number(process.env.PORT) || 8787;
