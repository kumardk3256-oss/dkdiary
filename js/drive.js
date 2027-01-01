// Google sign-in and Google Drive. Uses only the drive.file scope: the app can
// see files it created itself and nothing else in the user's Drive.
import { CONFIG } from './config.js';
import { STORES, mem, writeRaw, kvGet, kvSet, blobGet, save, uid, conflictPut, notify, deviceId } from './db.js';
import { mergeStore, strip } from './merge.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
let token = null;
export const status = { state: 'off', at: null, error: '' }; // off | signin | syncing | ok | offline | error
const subs = new Set();
export const onStatus = f => subs.add(f);
const set = (state, error = '') => { status.state = state; status.error = error; if (state === 'ok') status.at = Date.now(); subs.forEach(f => f(status)); };

export const configured = () => !!CONFIG.GOOGLE_CLIENT_ID;
export const linked = () => kvGet('drive_linked');
const valid = () => token && token.exp > Date.now() + 60000;
// Google's sign-in popup cannot report back to an app opened from the iPhone Home Screen,
// so that one case uses a full-page redirect.
const iosApp = () => navigator.standalone === true;

export async function init() {
  token = await kvGet('token') || null;
  if (location.hash.includes('state=')) await finishRedirect();
  if (!configured()) return;
  if (!iosApp()) loadGis().catch(() => {});
  if (await linked()) set(navigator.onLine ? (valid() ? 'ok' : 'signin') : 'offline');
}
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok;
    s.onerror = () => { s.remove(); no(new Error('Could not reach Google. Check the internet connection, or whether this network blocks Google.')); };
    document.head.append(s);
  });
}
async function accept(t) {
  token = { value: t.access_token, exp: Date.now() + Number(t.expires_in) * 1000 };
  await kvSet('token', token); await kvSet('drive_linked', true);
}
/** Must be called from a tap: browsers block sign-in popups otherwise. */
export async function signIn() {
  if (!configured()) throw new Error('Add your Google client ID to js/config.js first (README, step 2).');
  if (iosApp()) return redirect();
  if (!window.google?.accounts?.oauth2) await loadGis();
  const t = await new Promise((ok, no) => {
    google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.GOOGLE_CLIENT_ID, scope: SCOPE, prompt: '',
      callback: r => r.error ? no(new Error(r.error_description || r.error)) : ok(r),
      error_callback: e => no(new Error(e.type === 'popup_failed_to_open' ? 'The browser blocked the Google window. Allow pop-ups for this site and try again.' : 'Google sign-in was closed before it finished.')),
    }).requestAccessToken();
  });
  if (!google.accounts.oauth2.hasGrantedAllScopes(t, SCOPE)) throw new Error('Drive permission was not ticked, so nothing can be saved to Drive. Sign in again and tick the box.');
  await accept(t);
}
async function redirect() {
  const state = uid(); await kvSet('oauth_state', state);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: CONFIG.GOOGLE_CLIENT_ID, redirect_uri: location.origin + location.pathname, response_type: 'token', scope: SCOPE, state }));
  return new Promise(() => {});
}
async function finishRedirect() {
  const p = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  history.replaceState(null, '', location.pathname);
  const expected = await kvGet('oauth_state'); await kvSet('oauth_state', undefined);
  if (expected && p.state === expected && p.access_token && (p.scope || '').includes(SCOPE)) await accept(p);
}
export async function signOut() {
  token = null;
  for (const k of ['token', 'drive_linked', 'drive_ids', 'drive_rev']) await kvSet(k, undefined);
  set('off');
}

class HttpError extends Error { constructor(s, m) { super(m); this.status = s; } }
async function call(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + token.value, ...opt.headers } });
  if (r.status === 401) { token = null; await kvSet('token', undefined); throw new HttpError(401, 'signin'); }
  if (!r.ok) {
    const e = await r.json().catch(() => null);
    throw new HttpError(r.status, e?.error?.message || `Google Drive answered with error ${r.status}.`);
  }
  return r;
}
const json = async (u, o) => (await call(u, o)).json();
function multipart(meta, body, mime) {
  const b = 'rz' + uid();
  return { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b },
    body: new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`, body, `\r\n--${b}--`]) };
}
const upload = (meta, body, mime) => json(`${UP}/files?uploadType=multipart&fields=id,headRevisionId`, multipart(meta, body, mime));
async function byRole(role) {
  const q = `appProperties has { key='roz' and value='${role}' } and trashed=false`;
  return (await json(`${API}/files?` + new URLSearchParams({ q, orderBy: 'createdTime', fields: 'files(id,headRevisionId)', pageSize: '20' }))).files;
}
async function folder(role, name, parent) {
  const f = (await byRole(role))[0];
  if (f) return f.id;
  return (await json(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: { roz: role }, ...(parent && { parents: [parent] }) }) })).id;
}
export const snapshot = () => ({ format: 'roznamcha', schema_version: 1, saved_at: new Date().toISOString(),
  ...Object.fromEntries(STORES.map(s => [s, [...mem[s].values()].map(strip)])) });
export function check(d) {
  if (!d || d.format !== 'roznamcha' || !STORES.every(s => Array.isArray(d[s]) && d[s].every(r => r && typeof r.id === 'string' && typeof r.updated_at === 'number')))
    throw new Error('This is not a DKDiary data file, or it is damaged. Nothing was changed.');
  if (d.schema_version > 1) throw new Error('This data was saved by a newer version of the app. Reload to update, then try again.');
  return d;
}
/** Merge outside data (Drive or a backup file) into this device. Returns whether we hold anything the other side lacks. */
export async function absorb(data) {
  let push = false; const rows = [];
  for (const s of STORES) {
    const m = mergeStore(mem[s], data[s]);
    push ||= m.push;
    rows.push(...m.write.map(r => [s, r]));
    if (s === 'events' || s === 'tasks') for (const c of m.conflicts) await conflictPut({ id: uid(), store: s, at: Date.now(), ...c });
  }
  await writeRaw(rows);
  if (rows.length) notify();
  return push;
}

let again = false, running = null;
export function sync() {
  if (running) { again = true; return running; }
  running = (navigator.locks ? navigator.locks.request('roz-sync', run) : run())
    .finally(() => { running = null; if (again) { again = false; sync(); } });
  return running;
}
async function run() {
  if (!configured() || !await linked()) return set('off');
  if (!navigator.onLine) return set('offline');
  token = await kvGet('token') || token;
  if (!valid()) return set('signin');
  set('syncing');
  try { await round(); set('ok'); }
  catch (e) {
    if (e.status === 401) set('signin');
    else if (e.status === 404) { await kvSet('drive_ids', undefined); await kvSet('drive_rev', undefined); set('error', 'The Drive folder was moved or deleted. Tap Sync to create it again from this device.'); }
    else if (e instanceof TypeError) set('offline');
    else set('error', e.message);
  }
}
async function round() {
  let ids = await kvGet('drive_ids');
  let extras = [];
  if (!ids) {
    ids = { folder: await folder('folder', CONFIG.DRIVE_FOLDER) };
    ids.files = await folder('files', 'Attachments', ids.folder);
    const found = await byRole('db');
    ids.db = found[0]?.id; extras = found.slice(1); // two devices set up at the same moment
  }
  // Attachments first, so the data file never points at a file that is not there yet.
  for (const a of [...mem.attachments.values()]) {
    if (a.deleted_at) {
      if (a.drive_id && a._dirty) await call(`${API}/files/${a.drive_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' }).catch(e => { if (e.status !== 404) throw e; });
    } else if (!a.drive_id) {
      const blob = await blobGet(a.id);
      if (!blob) continue;
      const f = await upload({ name: a.name, parents: [ids.files], appProperties: { roz: 'attachment' } }, blob, a.mime);
      if (!mem.attachments.get(a.id)?.deleted_at) await save([['attachments', { ...mem.attachments.get(a.id), drive_id: f.id }]]);
    }
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    let rev = null, push = true;
    if (ids.db) {
      const meta = await json(`${API}/files/${ids.db}?fields=headRevisionId,trashed`);
      if (meta.trashed) throw new HttpError(404, 'trashed');
      rev = meta.headRevisionId;
      const dirty = STORES.some(s => [...mem[s].values()].some(r => r._dirty));
      if (rev === await kvGet('drive_rev') && !dirty && !extras.length) return;
      push = await absorb(check(await json(`${API}/files/${ids.db}?alt=media`)));
      for (const x of extras) { await absorb(check(await json(`${API}/files/${x.id}?alt=media`))); push = true; }
      if (push && (await json(`${API}/files/${ids.db}?fields=headRevisionId`)).headRevisionId !== rev) continue; // someone else just saved
    }
    if (push) {
      const sent = STORES.map(s => [s, new Map([...mem[s]].map(([k, r]) => [k, r.updated_at]))]);
      const body = JSON.stringify(snapshot());
      const res = ids.db
        ? await json(`${UP}/files/${ids.db}?uploadType=media&fields=id,headRevisionId`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body })
        : await upload({ name: CONFIG.DRIVE_FILE, parents: [ids.folder], mimeType: 'application/json', appProperties: { roz: 'db' } }, new Blob([body]), 'application/json');
      ids.db = res.id; rev = res.headRevisionId;
      const clean = [];
      for (const [s, m] of sent) for (const [id, at] of m) { // edits typed during the upload stay dirty
        const r = mem[s].get(id);
        if (r.updated_at === at && (r._dirty || r._base !== at)) clean.push([s, { ...strip(r), _base: at }]);
      }
      await writeRaw(clean);
    }
    for (const x of extras) await call(`${API}/files/${x.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
    await kvSet('drive_ids', ids); await kvSet('drive_rev', rev);
    return;
  }
  throw new Error('Another device is saving at the same time. Sync will try again shortly.');
}

export async function fetchAttachment(a) {
  if (!valid()) throw new Error('This file is in Google Drive. Sign in and sync to open it.');
  return (await call(`${API}/files/${a.drive_id}?alt=media`)).blob();
}
export async function backupToDrive() {
  if (!valid()) throw new Error('Sign in to Google Drive first.');
  await sync();
  if (status.state !== 'ok') throw new Error(status.error || 'Sync did not finish, so no backup was made.');
  const ids = await kvGet('drive_ids'), dir = await folder('backups', 'Backups', ids.folder);
  const name = `dkdiary-backup-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.json`;
  await upload({ name, parents: [dir], appProperties: { roz: 'backup' } }, new Blob([JSON.stringify(snapshot(), null, 1)]), 'application/json');
  return name;
}
