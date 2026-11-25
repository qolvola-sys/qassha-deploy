export const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0';
  const units = ['بايت', 'ك.ب', 'م.ب', 'ج.ب'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

export function timeAgo(timestamp) {
  if (!timestamp) return '';
  const diff = Math.max(0, Date.now() - timestamp) / 1000;
  if (diff < 60) return 'الآن';
  if (diff < 3600) return `قبل ${Math.floor(diff / 60)} دقيقة`;
  if (diff < 86400) return `قبل ${Math.floor(diff / 3600)} ساعة`;
  if (diff < 86400 * 30) return `قبل ${Math.floor(diff / 86400)} يوم`;
  return new Date(timestamp).toLocaleDateString('ar', { day: 'numeric', month: 'short' });
}

export const QUALITIES = [
  { key: 'audio', label: 'صوت', hint: 'M4A — أسرع تنزيل', video: false },
  { key: 'best', label: 'أفضل جودة', hint: 'أعلى دقة متاحة', video: true },
  { key: '2160', label: '4K', hint: '2160p', video: true },
  { key: '1440', label: '2K', hint: '1440p', video: true },
  { key: '1080', label: 'Full HD', hint: '1080p', video: true },
  { key: '720', label: 'HD', hint: '720p', video: true },
  { key: '480', label: 'متوسطة', hint: '480p', video: true },
  { key: '360', label: 'خفيفة', hint: '360p', video: true },
  { key: '240', label: 'أصغر حجم', hint: '240p', video: true },
];

const BY_KEY = new Map(QUALITIES.map((quality) => [quality.key, quality]));

export function qualityInfo(key) {
  return BY_KEY.get(String(key)) || { key: String(key), label: String(key), hint: '', video: true };
}

const BITRATE_KBPS = {
  audio: 192,
  best: 4000,
  2160: 14000,
  1440: 7000,
  1080: 3500,
  720: 1800,
  480: 900,
  360: 500,
  240: 300,
};

export function estimateBytes(quality, seconds) {
  if (!seconds) return 0;
  const kbps = BITRATE_KBPS[String(quality)] || 1500;
  return (kbps * 1000 * seconds) / 8;
}

export function youtubeId(value) {
  const raw = String(value || '').trim();
  try {
    const url = new URL(raw);
    if (url.hostname === 'youtu.be' || url.hostname === 'www.youtu.be') {
      return url.pathname.split('/').filter(Boolean)[0] || null;
    }
    const v = url.searchParams.get('v');
    if (v) return v;
    const parts = url.pathname.split('/').filter(Boolean);
    if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) return parts[1] || null;
    return null;
  } catch {
    return /^[a-zA-Z0-9_-]{11}$/.test(raw) ? raw : null;
  }
}

export function isYoutubeLink(value) {
  const id = youtubeId(value);
  if (!id) return false;
  return /^[a-zA-Z0-9_-]{11}$/.test(id);
}

export function parseTimecode(text) {
  const raw = String(text || '').trim();
  if (!raw) return 0;
  const parts = raw.split(':').map((part) => Number(part));
  if (parts.some((part) => Number.isNaN(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}
