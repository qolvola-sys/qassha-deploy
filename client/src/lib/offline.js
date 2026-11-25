const CACHE_NAME = 'qassha-media-v1';
const keyFor = (id) => `/__offline/${id}`;

const supported = () => typeof window !== 'undefined' && 'caches' in window;

export async function isSaved(id) {
  if (!supported()) return false;
  try {
    const cache = await caches.open(CACHE_NAME);
    return Boolean(await cache.match(keyFor(id)));
  } catch {
    return false;
  }
}

export async function collectSaved(ids) {
  if (!supported()) return new Set();
  try {
    const cache = await caches.open(CACHE_NAME);
    const found = new Set();
    await Promise.all(
      ids.map(async (id) => {
        if (await cache.match(keyFor(id))) found.add(id);
      }),
    );
    return found;
  } catch {
    return new Set();
  }
}

export async function save(song) {
  if (!supported()) throw new Error('هذا المتصفح لا يدعم الحفظ على الجهاز');
  const cache = await caches.open(CACHE_NAME);
  const existing = await cache.match(keyFor(song.id));
  if (existing) return true;

  const response = await fetch(song.downloadUrl, { credentials: 'same-origin' });
  if (!response.ok || !response.body) throw new Error('تعذّر حفظ المقطع على الجهاز');

  const headers = new Headers();
  headers.set('Content-Type', song.mime || response.headers.get('content-type') || 'application/octet-stream');
  headers.set('X-Qassha-Size', String(song.size || 0));
  headers.set('X-Qassha-Title', encodeURIComponent(song.title || ''));
  await cache.put(keyFor(song.id), new Response(response.body, { status: 200, headers }));
  return true;
}

export async function remove(id) {
  if (!supported()) return;
  const cache = await caches.open(CACHE_NAME);
  await cache.delete(keyFor(id));
}

export async function url(id) {
  if (!supported()) return null;
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(keyFor(id));
  if (!hit) return null;
  const blob = await hit.blob();
  return URL.createObjectURL(blob);
}

export async function clearAll() {
  if (!supported()) return;
  await caches.delete(CACHE_NAME);
}
