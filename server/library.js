import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';

const storeFile = path.join(paths.data, 'library.json');

const defaults = { defaultQuality: 'audio', saveThumbnails: true };

/*
 * كل زائر له صندوقه الخاص (مفتاحه معرّف الجهاز في الكوكي)،
 * فلا يرى أحد ما نزّله غيره.
 */
let data = { users: {} };

try {
  const raw = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  if (raw && raw.users && typeof raw.users === 'object') {
    for (const [uid, bucket] of Object.entries(raw.users)) {
      if (!bucket || typeof bucket !== 'object') continue;
      data.users[uid] = {
        songs: Array.isArray(bucket.songs) ? bucket.songs.filter((song) => song && song.id) : [],
        settings: { ...defaults, ...(bucket.settings || {}) },
      };
    }
  }
} catch {
  /* first run */
}

let timer = null;

function flush() {
  try {
    for (const [uid, bucket] of Object.entries(data.users)) {
      const untouched = JSON.stringify(bucket.settings) === JSON.stringify(defaults);
      if (!bucket.songs.length && untouched) delete data.users[uid];
    }
    fs.mkdirSync(paths.data, { recursive: true });
    const tmp = `${storeFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, storeFile);
  } catch (error) {
    console.error('[library] save failed:', error.message);
  }
}

function persist() {
  clearTimeout(timer);
  timer = setTimeout(flush, 200);
}

function bucket(uid, create = false) {
  const key = String(uid || '');
  if (!key) return null;
  const hit = data.users[key];
  if (hit) return hit;
  if (!create) return null;
  const fresh = { songs: [], settings: { ...defaults } };
  data.users[key] = fresh;
  return fresh;
}

export function songs(uid) {
  return bucket(uid)?.songs || [];
}

export function allSongs() {
  const out = [];
  for (const [uid, entry] of Object.entries(data.users)) {
    for (const song of entry.songs) out.push({ uid, song });
  }
  return out;
}

export function find(id) {
  for (const entry of Object.values(data.users)) {
    const hit = entry.songs.find((song) => song.id === id);
    if (hit) return hit;
  }
  return null;
}

export function get(uid, id) {
  const entry = bucket(uid);
  if (!entry) return null;
  return entry.songs.find((song) => song.id === id) || null;
}

export function add(uid, song) {
  const entry = bucket(uid, true);
  if (!entry) return song;
  entry.songs = [song, ...entry.songs.filter((item) => item.id !== song.id)].slice(0, 200);
  persist();
  return song;
}

export function patch(uid, id, changes) {
  const song = get(uid, id);
  if (!song) return null;
  const allowed = {};
  if (typeof changes.favorite === 'boolean') allowed.favorite = changes.favorite;
  if (typeof changes.title === 'string' && changes.title.trim()) allowed.title = changes.title.trim().slice(0, 200);
  Object.assign(song, allowed);
  persist();
  return song;
}

export function markExpired(uid, id) {
  const song = get(uid, id);
  if (!song || song.expired) return song;
  song.expired = true;
  delete song.expiresAt;
  persist();
  return song;
}

export function remove(uid, id) {
  const entry = bucket(uid);
  if (!entry) return null;
  const index = entry.songs.findIndex((song) => song.id === id);
  if (index < 0) return null;
  const [song] = entry.songs.splice(index, 1);
  persist();
  return song;
}

export function settings(uid) {
  return { ...defaults, ...(bucket(uid)?.settings || {}) };
}

export function updateSettings(uid, changes) {
  const entry = bucket(uid, true);
  if (!entry) return { ...defaults };
  const next = { ...defaults, ...entry.settings };
  if (typeof changes.defaultQuality === 'string' && changes.defaultQuality) next.defaultQuality = changes.defaultQuality;
  if (typeof changes.saveThumbnails === 'boolean') next.saveThumbnails = changes.saveThumbnails;
  entry.settings = next;
  persist();
  return next;
}

export function stats(uid) {
  const list = songs(uid);
  return {
    count: list.length,
    bytes: list.reduce((sum, song) => sum + (song.size || 0), 0),
    duration: list.reduce((sum, song) => sum + (song.duration || 0), 0),
    videos: list.filter((song) => song.kind === 'video').length,
    audios: list.filter((song) => song.kind === 'audio').length,
    favorites: list.filter((song) => song.favorite).length,
  };
}

export function flushSync() {
  clearTimeout(timer);
  flush();
}
