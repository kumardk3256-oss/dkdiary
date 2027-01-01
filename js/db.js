// IndexedDB storage. Everything is saved here first, so the app works offline;
// Google Drive is synced from this copy.
import { STORES } from './merge.js';
export { STORES };

const NAME = 'roznamcha', LOCAL = ['blobs', 'kv', 'conflicts'];
let db;
export const mem = Object.fromEntries(STORES.map(s => [s, new Map()]));
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
const channel = 'BroadcastChannel' in window ? new BroadcastChannel(NAME) : null;
if (channel) channel.onmessage = async () => { await loadAll(); listeners.forEach(f => f({ remote: true })); };

const wrap = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); });

export async function open() {
  const req = indexedDB.open(NAME, 1);
  req.onupgradeneeded = () => {
    for (const s of STORES) req.result.createObjectStore(s, { keyPath: 'id' });
    req.result.createObjectStore('blobs');
    req.result.createObjectStore('kv');
    req.result.createObjectStore('conflicts', { keyPath: 'id' });
  };
  db = await wrap(req);
  await loadAll();
}
async function loadAll() {
  const t = db.transaction(STORES);
  await Promise.all(STORES.map(async s => { const rows = await wrap(t.objectStore(s).getAll()); mem[s] = new Map(rows.map(r => [r.id, r])); }));
}

export const uid = () => crypto.randomUUID();
export const kvGet = k => wrap(db.transaction('kv').objectStore('kv').get(k));
export async function kvSet(k, v) { const t = db.transaction('kv', 'readwrite'); v === undefined ? t.objectStore('kv').delete(k) : t.objectStore('kv').put(v, k); await done(t); }
export const blobGet = id => wrap(db.transaction('blobs').objectStore('blobs').get(id));
export async function blobSet(id, b) { const t = db.transaction('blobs', 'readwrite'); b ? t.objectStore('blobs').put(b, id) : t.objectStore('blobs').delete(id); await done(t); }
export const conflicts = () => wrap(db.transaction('conflicts').objectStore('conflicts').getAll());
export async function conflictPut(c) { const t = db.transaction('conflicts', 'readwrite'); t.objectStore('conflicts').put(c); await done(t); }
export async function conflictDel(id) { const t = db.transaction('conflicts', 'readwrite'); t.objectStore('conflicts').delete(id); await done(t); }

let device;
export async function deviceId() { device ||= await kvGet('device_id'); if (!device) { device = uid(); await kvSet('device_id', device); } return device; }

/** User edits: stamps the record and marks it for sync. changes = [[store, record], …] saved together. */
export async function save(changes) {
  const dev = await deviceId(), rows = changes.map(([s, r]) => {
    const old = mem[s].get(r.id);
    return [s, { ...r, updated_at: Math.max(Date.now(), (old?.updated_at || 0) + 1), device_id: dev, _dirty: 1, _base: old?._base }];
  });
  await writeRaw(rows);
  listeners.forEach(f => f({ local: true }));
}
/** Sync and seeding: writes records exactly as given. */
export async function writeRaw(rows) {
  if (!rows.length) return;
  const t = db.transaction(STORES, 'readwrite');
  for (const [s, r] of rows) t.objectStore(s).put(r);
  await done(t);
  for (const [s, r] of rows) mem[s].set(r.id, r);
  channel?.postMessage(1);
}
export const notify = () => listeners.forEach(f => f({ sync: true }));

/** Deleted records stay as small tombstones, so the deletion reaches other devices. */
export const tombstone = (r, extra = {}) => ({ id: r.id, created_at: r.created_at, deleted_at: new Date().toISOString(), ...extra });
export const live = s => [...mem[s].values()].filter(r => !r.deleted_at);
export const unsynced = () => STORES.reduce((n, s) => n + [...mem[s].values()].filter(r => r._dirty).length, 0);

export async function eraseDevice() {
  const t = db.transaction([...STORES, ...LOCAL], 'readwrite');
  for (const s of [...STORES, ...LOCAL]) t.objectStore(s).clear();
  await done(t);
  for (const s of STORES) mem[s] = new Map();
  channel?.postMessage(1);
}
