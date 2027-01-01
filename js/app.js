// Screens and interactions.
import { CONFIG } from './config.js';
import * as db from './db.js';
import * as D from './dates.js';
import * as T from './tags.js';
import * as speech from './speech.js';
import * as drive from './drive.js';
import * as R from './reminders.js';
import * as I from './insights.js';
import * as X from './export.js';
import * as lock from './lock.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON = {
  diary: 'M5 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5zM9 3v18M12 8h4M12 12h4', tasks: 'M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6.5h9M11 12.5h9M11 18.5h9',
  find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5', insights: 'M5 20v-7M12 20V4M19 20v-10', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3', clip: 'M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.4 3.4 0 0 1 4.8 4.8l-8.3 8.3a1.7 1.7 0 0 1-2.4-2.4L14.5 7.500',
  flag: 'M6 21V4h11l-2 4 2 4H6', bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4', repeat: 'M4 11a6 6 0 0 1 6-6h8M15 2l3 3-3 3M20 13a6 6 0 0 1-6 6H6M9 22l-3-3 3-3', check: 'M5 12.500l4.500 4.500L19 7' };
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;
const TABS = [['diary', 'Diary'], ['tasks', 'Tasks'], ['find', 'Find'], ['insights', 'Insights'], ['settings', 'Settings']];
const LANGS = [['en-IN', 'English (India)'], ['hi-IN', 'हिन्दी'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['bn-IN', 'বাংলা'], ['mr-IN', 'मराठी'], ['ta-IN', 'தமிழ்'], ['te-IN', 'తెలుగు'], ['gu-IN', 'ગુજરાતી'], ['pa-IN', 'ਪੰਜਾਬੀ']];

let tab = "diary", prefs = { lang: "en-IN", autolock: 1 }, unlocked = false, shownDays = 30;
let find = { q: '', from: '', to: '', tag: '', kind: '' };
let range = { preset: '30', from: '', to: '', unit: 'auto' }, showSummary = false, doneOpen = false;
const options = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}"${k === String(v ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
const files = id => db.live('attachments').filter(a => a.owner_id === id);

/* ---------- toast ---------- */
let toastTimer; const toastEl = $('#toast');
function toast(msg, action, fn) {
  const t = toastEl;
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  // A modal dialog covers everything else on the page, so the message has to live inside it.
  ($('#dlg').open ? $('#dlg') : document.body).append(t); t.classList.add('on');
  if (action) t.querySelector('button').onclick = () => { t.classList.remove('on'); fn(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), action ? 8000 : 4500);
}
const fail = e => { console.error(e); toast(e.message || 'Something went wrong. Try again.'); };

/* ---------- entry form, shared by quick capture and editing ---------- */
const blank = kind => ({ kind, text: '', date: null, dateAuto: true, time: '', tags: [], tagsAuto: true, priority: 'medium', prioAuto: true, repeat: 'none', repeatAuto: true, lead: '', leadAuto: true, add: [], drop: [] });
function fromRecord(r) {
  const task = r.kind === 'task', rem = task && R.reminderOf(r.id);
  return { ...blank(r.kind), id: r.id, text: r.text, date: task ? r.due_date : r.event_date, time: (task ? r.due_time : r.event_time) || '', tags: [...r.tag_ids || []],
    priority: r.priority, repeat: r.repeat, lead: rem ? String(rem.lead_minutes) : '', dateAuto: false, tagsAuto: false, prioAuto: false, repeatAuto: false, leadAuto: false };
}
class Form {
  constructor(root, state, after) {
    this.root = root; this.s = state; this.after = after;
    root.innerHTML = `<form class="form"><div class="write"><textarea rows="1" aria-label="${state.kind === 'task' ? 'Task' : 'Diary entry'}" placeholder="${state.kind === 'task' ? 'What needs doing, and when?' : 'What happened? Say or type it.'}"></textarea>
      <button type="button" class="mic" aria-label="Speak">${icon('mic')}</button></div><div class="meta"></div></form>`;
    this.ta = root.querySelector('textarea'); this.meta = root.querySelector('.meta'); this.ta.value = state.text;
    this.ta.oninput = () => { this.s.text = this.ta.value; this.parse(); this.draw(); this.grow(); };
    this.ta.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.save(); } };
    root.querySelector('form').onsubmit = e => { e.preventDefault(); this.save(); };
    root.querySelector('.mic').onclick = () => this.voice();
    root.addEventListener('pointerdown', e => { if (!e.target.closest('.primary')) return; speech.stop(); this.draw = () => {}; setTimeout(() => { delete this.draw; this.draw(); }, 800); });
    this.meta.onclick = e => this.click(e); this.meta.onchange = e => this.change(e);
    this.parse(); this.draw(); requestAnimationFrame(() => this.grow());
  }
  grow() { this.ta.style.height = 'auto'; this.ta.style.height = Math.min(this.ta.scrollHeight, innerHeight * .35) + 'px'; }
  parse() {
    const s = this.s, task = s.kind === 'task';
    this.hits = D.findDates(s.text, { future: task });
    if (s.dateAuto) {
      s.date = this.hits[0]?.date ?? (task ? null : D.today());
      s.time = D.findTime(s.text) || '';
      if (task && s.time && !s.date) s.date = D.today();
    }
    if (task && s.repeatAuto) { s.repeat = D.findRepeat(s.text) || 'none'; if (s.repeat !== 'none' && !s.date) s.date = D.today(); }
    if (task && s.prioAuto) s.priority = /\b(urgent|asap|important|critical)\b|ज़रूरी|जरूरी/i.test(s.text) ? 'high' : 'medium';
    if (task && s.leadAuto) s.lead = s.date ? '0' : '';
    if (s.tagsAuto) s.tags = T.suggestTags(s.text);
  }
  draw() {
    const s = this.s, task = s.kind === 'task', on = s.id || s.text.trim() || s.add.length;
    this.root.classList.toggle('open', !!on);
    if (!on) { this.meta.innerHTML = ''; return; }
    const hit = this.hits.find(h => h.date === s.date), alts = this.hits.filter((h, i, a) => h.date !== s.date && a.findIndex(x => x.date === h.date) === i);
    const why = hit ? `from “${esc(hit.text)}”` : !task && s.dateAuto ? 'no date mentioned, so today' : '';
    const others = T.tagList().filter(t => !s.tags.includes(t.id));
    const have = s.id ? files(s.id).filter(a => !s.drop.includes(a.id)) : [];
    this.meta.innerHTML = `
      <div class="when"><label>${task ? 'Due' : 'Event date'} <input type="date" name="date" value="${s.date || ''}"></label>
        <label>Time <input type="time" name="time" value="${s.time}"></label>
        <span class="why">${why}</span>
        ${alts.map(h => `<button type="button" class="chip" data-f="alt" data-v="${h.date}">Use ${D.fmt(h.date, { day: 'numeric', month: 'short' })}, “${esc(h.text)}”</button>`).join('')}</div>
      ${task ? `<div class="opts"><fieldset class="seg"><legend class="sr">Priority</legend>${['low', 'medium', 'high'].map(p => `<label><input type="radio" name="priority" value="${p}"${s.priority === p ? ' checked' : ''}><span>${p[0].toUpperCase() + p.slice(1)}</span></label>`).join('')}</fieldset>
        <label><span class="sr">Repeat</span><select name="repeat"${s.date ? '' : ' disabled'}>${options([['none', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']], s.repeat)}</select></label>
        <label><span class="sr">Reminder</span><select name="lead"${s.date ? '' : ' disabled'}>${options(R.LEADS, s.lead)}</select></label></div>` : ''}
      <div class="chips">${s.tags.map(id => T.tagName(id) && `<button type="button" class="chip on" data-f="untag" data-v="${id}" aria-label="Remove tag ${esc(T.tagName(id))}">${esc(T.tagName(id))} ×</button>`).filter(Boolean).join('')}
        <select name="tag" aria-label="Add a tag">${options([['', 'Add tag'], ...others.map(t => [t.id, t.name]), ['+', 'New tag…']], '')}</select>
        ${have.map(a => `<button type="button" class="chip" data-f="drop" data-v="${a.id}" aria-label="Remove file ${esc(a.name)}">${esc(a.name)} ×</button>`).join('')}
        ${s.add.map((a, i) => `<button type="button" class="chip" data-f="unadd" data-v="${i}" aria-label="Remove file ${esc(a.name)}">${esc(a.name)} ×</button>`).join('')}</div>
      <div class="go"><button type="button" class="ghost" data-f="attach">${icon('clip')} Attach</button>
        ${window.MediaRecorder ? `<button type="button" class="ghost" data-f="memo">${speech.recording() ? 'Stop recording' : 'Voice memo'}</button>` : ''}
        <button type="button" class="ghost" data-f="cancel">${s.id ? 'Cancel' : 'Clear'}</button>
        <button class="primary">${s.id ? 'Save changes' : task ? 'Save task' : 'Save entry'}</button></div>`;
  }
  change(e) {
    const { name, value } = e.target, s = this.s;
    if (name === 'date') { s.date = value || (s.kind === 'task' ? null : D.today()); s.dateAuto = false; if (!s.date) { s.repeat = 'none'; s.lead = ''; } else if (s.leadAuto) s.lead = '0'; }
    if (name === 'time') { s.time = value; s.dateAuto = false; }
    if (name === 'priority') { s.priority = value; s.prioAuto = false; return; }
    if (name === 'repeat') { s.repeat = value; s.repeatAuto = false; return; }
    if (name === 'lead') { s.lead = value; s.leadAuto = false; return; }
    if (name === 'tag') {
      s.tagsAuto = false;
      if (value === '+') return ask('New tag', 'Tag name', async v => { s.tags.push(await makeTag(v)); this.draw(); }, () => this.draw());
      if (value) s.tags.push(value);
    }
    this.draw();
  }
  click(e) {
    const b = e.target.closest('[data-f]'); if (!b) return;
    const { f, v } = b.dataset, s = this.s;
    if (f === 'alt') { s.date = v; s.dateAuto = false; }
    if (f === 'untag') { s.tags = s.tags.filter(x => x !== v); s.tagsAuto = false; }
    if (f === 'drop') s.drop.push(v);
    if (f === 'unadd') s.add.splice(v, 1);
    if (f === 'cancel') return s.id ? this.after() : this.reset();
    if (f === 'attach') return pick(async list => { for (const x of list) { try { s.add.push(await prepare(x)); } catch (err) { fail(err); } } this.draw(); });
    if (f === 'memo') {
      if (speech.recording()) return speech.stopMemo();
      speech.stop();
      return speech.startMemo((blob, mime) => { s.add.push({ blob, mime, name: `Voice memo ${new Date().toTimeString().slice(0, 5).replace(':', '.')}.${mime.includes('mp4') ? 'm4a' : 'webm'}` }); this.draw(); })
        .then(() => this.draw(), () => toast('Microphone access is off. Allow it in the browser’s site settings.'));
    }
    this.draw();
  }
  voice() {
    if (speech.listening()) return speech.stop();
    const before = this.ta.value.trim(), mic = this.root.querySelector('.mic');
    mic.classList.add('live'); mic.setAttribute('aria-label', 'Stop listening');
    speech.start({ lang: prefs.lang, onError: toast,
      onText: t => { if (this.dead) return; this.ta.value = (before ? before + ' ' : '') + t; this.ta.oninput(); },
      onEnd: () => { mic.classList.remove('live'); mic.setAttribute('aria-label', 'Speak'); } });
  }
  reset() { speech.stop(); this.s = blank(this.s.kind); this.ta.value = ''; this.parse(); this.draw(); this.grow(); }
  async save() {
    const s = this.s; s.text = this.ta.value.trim();
    if (speech.recording()) return toast('Stop the voice memo first.');
    if (!s.text && !s.add.length) return this.ta.focus();
    if (this.busy) return; this.busy = true;
    try {
      if (!s.text) s.text = s.add[0].name;
      const r = await store(s), isNew = !s.id;
      if (isNew) { this.dead = true; this.reset(); this.dead = false; this.ta.blur(); }
      this.after?.(r);
      toast(isNew ? (r.kind === 'task' ? `Task saved${r.due_date ? ', due ' + D.relative(r.due_date) : ''}.` : `Saved under ${D.relative(r.event_date)}.`) : 'Changes saved.',
        isNew ? 'Undo' : null, () => db.save(remove(r)));
      navigator.storage?.persist?.();
      if (r.kind === 'task' && s.lead !== '' && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    } catch (e) { fail(e); } finally { this.busy = false; }
  }
}
async function store(s) {
  const task = s.kind === 'task', now = new Date().toISOString(), table = task ? 'tasks' : 'events';
  const old = s.id ? db.mem[table].get(s.id) : null, id = s.id || db.uid(), out = [];
  const r = { ...(old ? Object.fromEntries(Object.entries(old).filter(([k]) => k[0] !== '_')) : { id, kind: s.kind, entry_timestamp: now, created_at: now }), text: s.text, tag_ids: s.tags };
  if (task) {
    Object.assign(r, { due_date: s.date || null, due_time: s.date && s.time || null, priority: s.priority, repeat: s.date ? s.repeat : 'none', status: old?.status || 'open', completed_at: old?.completed_at || null, series_id: old?.series_id || id });
    if (!old || old.due_date !== r.due_date) r.repeat_anchor_day = r.due_date ? +r.due_date.slice(8) : null;
    out.push(...reminderRows(r, s.lead));
  } else Object.assign(r, { event_date: s.date || D.today(), event_time: s.time || null });
  for (const a of s.add) { const aid = db.uid(); await db.blobSet(aid, a.blob); out.push(['attachments', { id: aid, owner_id: id, name: a.name, mime: a.mime, size: a.blob.size, drive_id: null, created_at: now }]); }
  for (const x of s.drop) { const a = db.mem.attachments.get(x); out.push(['attachments', db.tombstone(a, { drive_id: a.drive_id })]); db.blobSet(x, null); }
  await db.save([[table, r], ...out]);
  return r;
}
function reminderRows(t, lead) {
  const id = 'rem_' + t.id, old = db.mem.reminders.get(id);
  if (lead === '' || lead == null || !t.due_date) return old && !old.deleted_at ? [['reminders', db.tombstone(old)]] : [];
  return [['reminders', { id, task_id: t.id, lead_minutes: +lead, remind_at: R.remindAt(t, +lead), created_at: old?.created_at || new Date().toISOString() }]];
}
function remove(r) {
  const out = [[r.kind === 'task' ? 'tasks' : 'events', db.tombstone(r, { kind: r.kind })]];
  const rem = r.kind === 'task' && R.reminderOf(r.id); if (rem) out.push(['reminders', db.tombstone(rem)]);
  for (const a of files(r.id)) out.push(['attachments', db.tombstone(a, { drive_id: a.drive_id })]);
  return out;
}
async function makeTag(name) {
  name = name.trim().slice(0, 30);
  const same = db.live('tags').find(t => t.name.toLowerCase() === name.toLowerCase());
  if (same) return same.id;
  const id = db.uid(); await db.save([['tags', { id, name, keywords: [], created_at: new Date().toISOString() }]]); return id;
}
async function toggle(id) {
  const t = db.mem.tasks.get(id), out = [];
  if (t.status === 'done') {
    out.push(['tasks', { ...t, status: 'open', completed_at: null }]);
    const n = t.next_id && db.mem.tasks.get(t.next_id); // take back the copy that finishing created, unless it was used
    if (n && !n.deleted_at && n.status === 'open') out.push(...remove(n));
  } else {
    const d = { ...t, status: 'done', completed_at: new Date().toISOString() };
    if (t.repeat !== 'none' && t.due_date) {
      const due = D.nextDue(t.due_date, t.repeat, t.repeat_anchor_day);
      // Fixed id: finishing the same task on two devices still creates one next task.
      const n = { ...t, id: `${t.series_id}_${due}`, due_date: due, entry_timestamp: d.completed_at, created_at: d.completed_at, next_id: null };
      d.next_id = n.id;
      const ex = db.mem.tasks.get(n.id);
      if (!ex || ex.deleted_at) out.push(['tasks', n], ...reminderRows(n, R.reminderOf(t.id)?.lead_minutes));
    }
    out.unshift(['tasks', d]);
    toast(d.next_id ? `Done. Next one is due ${D.relative(db.mem.tasks.get(d.next_id)?.due_date || out.find(o => o[1].id === d.next_id)[1].due_date)}.` : 'Task done.', 'Undo', () => toggle(id));
  }
  await db.save(out);
}

/* ---------- attachments ---------- */
function pick(fn, accept = '') { const f = $('#file'); f.accept = accept; f.value = ''; f.onchange = () => fn([...f.files]); f.click(); }
async function prepare(file) {
  if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size > 6e5) {
    try { // large photos are resized to 1800 px so sync stays quick
      const b = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(b.width, b.height)), c = document.createElement('canvas');
      c.width = b.width * k; c.height = b.height * k; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
      if (blob && blob.size < file.size) return { blob, mime: 'image/jpeg', name: file.name.replace(/\.\w+$/, '') + '.jpg' };
    } catch { /* keep the original */ }
  }
  if (file.size > 25e6) throw new Error(`${file.name} is larger than 25 MB. Put it in Drive yourself and paste its link in the entry.`);
  return { blob: file.slice(0, file.size, file.type), mime: file.type || 'application/octet-stream', name: file.name };
}
async function openFile(id) {
  const a = db.mem.attachments.get(id);
  let b = await db.blobGet(id);
  if (!b) {
    if (!a.drive_id) throw new Error('This file is still on the device that added it. Sync that device first.');
    toast('Getting the file from Google Drive…'); b = await drive.fetchAttachment(a); await db.blobSet(id, b);
  }
  // Only plain media is shown in the app. Anything else is downloaded, never opened as a page.
  const safe = /^(image\/(jpeg|png|webp|gif)|audio\/[\w.-]+|video\/[\w.-]+)$/.test(a.mime);
  if (!safe) return X.download(new Blob([b], { type: 'application/octet-stream' }), a.name);
  const u = URL.createObjectURL(new Blob([b], { type: a.mime })), k = a.mime.split('/')[0];
  dialog(`<h2>${esc(a.name)}</h2>${k === 'image' ? `<img src="${u}" alt="${esc(a.name)}">` : `<${k} controls src="${u}"></${k}>`}<div class="go"><button class="ghost" data-x="dl">Download</button><button class="primary" data-x="close">Close</button></div>`,
    { dl: () => X.download(b, a.name) }, () => URL.revokeObjectURL(u));
}

/* ---------- dialogs ---------- */
let onClose;
function dialog(html, acts = {}, closed) {
  const d = $('#dlg'); if (d.open) { const f = onClose; onClose = null; d.close(); f?.(); }
  onClose = closed;
  document.body.append(toastEl); d.innerHTML = `<div class="sheet">${html}</div>`;
  d.onclick = e => { if (e.target === d) return d.close(); const x = e.target.closest('[data-x]')?.dataset.x; if (x === 'close') d.close(); else if (x) Promise.resolve(acts[x]()).catch(fail); };
  d.onclose = () => { if (d.open) return; /* late event from the dialog this one replaced */ document.body.append(toastEl); d.innerHTML = ''; const f = onClose; onClose = null; f?.(); };
  d.showModal(); return d;
}
function ask(title, label, ok, cancel, attrs = '', yes = 'Add') {
  let sent = false;
  const nest = document.createElement('dialog'); nest.className = 'small'; document.body.append(nest);
  nest.innerHTML = `<div class="sheet"><form method="dialog"><h2>${esc(title)}</h2><label class="stack">${esc(label)}<input name="v" required maxlength="60" autocomplete="off" ${attrs}></label><div class="go"><button type="button" class="ghost">Cancel</button><button class="primary">${yes}</button></div></form></div>`;
  nest.querySelector('.ghost').onclick = () => nest.close();
  nest.querySelector('form').onsubmit = e => { e.preventDefault(); const v = nest.querySelector('input').value.trim(); if (!v) return; sent = true; nest.close(); Promise.resolve(ok(v)).catch(fail); };
  nest.onclose = () => { nest.remove(); if (!sent) cancel?.(); };
  nest.showModal();
}
function confirmBox(title, text, yes, fn) { dialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="go"><button class="ghost" data-x="close">Cancel</button><button class="danger" data-x="y">${esc(yes)}</button></div>`, { y: async () => { $('#dlg').close(); await fn(); } }); }
const recordOf = id => db.mem.events.get(id) || db.mem.tasks.get(id);
function edit(id) {
  const r = recordOf(id); if (!r || r.deleted_at) return;
  const task = r.kind === 'task';
  const d = dialog(`<h2>${task ? 'Edit task' : 'Edit entry'}</h2><div id="ef"></div>
    <p class="note">Entered on ${esc(new Date(r.entry_timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}</p>
    <div class="files">${files(id).map(a => `<button class="ghost" data-x="f${a.id}">${icon('clip')} Open ${esc(a.name)}</button>`).join('')}</div>
    <div class="files">${task && r.due_date ? `<a class="ghost" target="_blank" rel="noopener" href="${esc(R.googleCalendarLink(r))}">Add to Google Calendar</a><button class="ghost" data-x="ics">Calendar file (.ics)</button>` : ''}
    <button class="ghost bad" data-x="del">${task ? 'Delete task' : 'Delete entry'}</button></div>`,
  { ics: () => X.download(new Blob([R.toICS([r])], { type: 'text/calendar' }), 'task.ics'),
    del: async () => {
      const keep = [r, ...files(id), task && R.reminderOf(id)].filter(Boolean), rows = remove(r);
      d.close(); await db.save(rows);
      toast(task ? 'Task deleted.' : 'Entry deleted.', 'Undo', () => db.save(keep.map(k => [k === r ? (task ? 'tasks' : 'events') : k.owner_id ? 'attachments' : 'reminders', k])));
    },
    ...Object.fromEntries(files(id).map(a => ['f' + a.id, () => openFile(a.id)])) }, () => { form.dead = true; speech.stop(); speech.stopMemo(); });
  const form = new Form($('#ef'), fromRecord(r), () => d.close());
}

/* ---------- pieces ---------- */
const tagsLine = r => (r.tag_ids || []).map(T.tagName).filter(Boolean).map(n => `<span class="tag">${esc(n)}</span>`).join('');
const attLine = r => { const n = files(r.id).length; return n ? `<span class="bit">${icon('clip')}${n} ${n === 1 ? 'file' : 'files'}</span>` : ''; };
const eventRow = e => `<li><button class="entry" data-act="edit" data-id="${esc(e.id)}"><span class="text">${esc(e.text)}</span><span class="bits">${e.event_time ? `<span class="bit">${e.event_time}</span>` : ''}${tagsLine(e)}${attLine(e)}</span></button></li>`;
function taskRow(t) {
  const late = t.status !== 'done' && t.due_date && t.due_date < D.today();
  return `<li class="task ${t.status} p-${t.priority}"><button class="tick" role="checkbox" aria-checked="${t.status === 'done'}" aria-label="${t.status === 'done' ? 'Mark as not done' : 'Mark as done'}: ${esc(t.text.slice(0, 60))}" data-act="toggle" data-id="${esc(t.id)}">${icon('check')}</button>
    <button class="entry" data-act="edit" data-id="${esc(t.id)}"><span class="text">${esc(t.text)}</span><span class="bits">
    ${t.due_date ? `<span class="bit${late ? ' late' : ''}">${late ? 'Overdue, ' : ''}${D.relative(t.due_date)}${t.due_time ? ' ' + t.due_time : ''}</span>` : ''}
    ${t.priority !== 'medium' ? `<span class="bit ${t.priority}">${icon('flag')}${t.priority === 'high' ? 'High' : 'Low'}</span>` : ''}
    ${t.repeat !== 'none' ? `<span class="bit">${icon('repeat')}${{ daily: 'Every day', weekly: 'Every week', monthly: 'Every month' }[t.repeat]}</span>` : ''}
    ${R.reminderOf(t.id) && t.status !== 'done' ? `<span class="bit">${icon('bell')}<span class="sr">Reminder on</span></span>` : ''}${tagsLine(t)}${attLine(t)}</span></button></li>`;
}
function dayBlock(day, list) {
  const d = D.fromISO(day), rel = D.daysBetween(D.today(), day);
  const small = rel === 0 ? 'Today' : rel === -1 ? 'Yesterday' : d.toLocaleDateString('en-IN', { weekday: 'short' });
  return `<section class="day" aria-label="${esc(D.fmt(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}"><div class="date"><b>${d.getDate()}</b><span>${d.toLocaleDateString('en-IN', { month: 'short' })}${day.slice(0, 4) !== D.today().slice(0, 4) ? ' ' + day.slice(0, 4) : ''}</span><span>${small}</span></div><ul>${list.map(e => e.kind === 'task' ? taskRow(e) : eventRow(e)).join('')}</ul></section>`;
}
const byDay = list => { const g = new Map(); for (const e of list) { const k = e.event_date || e.due_date; g.has(k) ? g.get(k).push(e) : g.set(k, [e]); } return g; };
const newest = (a, b) => (a.event_date === b.event_date ? (a.event_time || '99') + a.entry_timestamp < (b.event_time || '99') + b.entry_timestamp : a.event_date < b.event_date) ? 1 : -1;

/* ---------- screens ---------- */
const VIEWS = {
  diary() {
    const ev = db.live('events').sort(newest), g = [...byDay(ev)], past = I.onThisDay(), late = I.overdue().length, soon = I.upcoming().length;
    const wk = I.stats(D.addDays(D.today(), -6), D.today());
    return `${ev.length || soon || late ? `<p class="digest">In the last 7 days you wrote ${wk.ev.length} ${wk.ev.length === 1 ? 'entry' : 'entries'} and finished ${wk.completed.length} ${wk.completed.length === 1 ? 'task' : 'tasks'}. <button class="link" data-act="tab" data-v="tasks">${soon} due in the next 7 days${late ? `, ${late} overdue` : ''}</button></p>` : ''}
      ${past.length ? `<section class="memory"><h2>On this day</h2>${past.slice(0, 5).map(e => `<button class="entry" data-act="edit" data-id="${esc(e.id)}"><b>${e.event_date.slice(0, 4)}</b><span class="text">${esc(e.text)}</span></button>`).join('')}</section>` : ''}
      ${g.length ? g.slice(0, shownDays).map(([d, l]) => dayBlock(d, l)).join('') : `<div class="empty"><h2>Write the first line</h2><p>Type or speak what happened. Mention a day, such as “last Tuesday” or “15 Dec 2026”, and the entry is filed under that date.</p></div>`}
      ${g.length > shownDays ? '<button class="ghost wide" data-act="more">Show older days</button>' : ''}`;
  },
  tasks() {
    const rank = { high: 0, medium: 1, low: 2 }, now = D.today(), all = db.live('tasks');
    const open = all.filter(t => t.status !== 'done').sort((a, b) => (a.due_date || '9') + (a.due_time || '99') + rank[a.priority] < (b.due_date || '9') + (b.due_time || '99') + rank[b.priority] ? -1 : 1);
    const done = all.filter(t => t.status === 'done').sort((a, b) => a.completed_at < b.completed_at ? 1 : -1);
    const G = [['Overdue', t => t.due_date && t.due_date < now], ['Today', t => t.due_date === now], ['Next 7 days', t => t.due_date > now && t.due_date <= D.addDays(now, 7)], ['Later', t => t.due_date > D.addDays(now, 7)], ['No due date', t => !t.due_date]];
    return `${open.length ? G.map(([n, f]) => { const l = open.filter(f); return l.length ? `<section class="group"><h2>${n} <small>${l.length}</small></h2><ul>${l.map(taskRow).join('')}</ul></section>` : ''; }).join('') : `<div class="empty"><h2>${done.length ? 'Nothing left to do' : 'Add your first task'}</h2><p>Try “Pay electricity bill on 5 Jan at 10 am” or “Submit report every Monday”. The date, time and repeat are filled in for you.</p></div>`}
      ${done.length ? `<details class="group"${doneOpen ? ' open' : ''} id="done"><summary>Done <small>${done.length}</small></summary><ul>${done.slice(0, 100).map(taskRow).join('')}</ul></details>` : ''}
      ${open.some(t => t.due_date) ? '<button class="ghost wide" data-act="ics">Send all open tasks to a calendar (.ics)</button>' : ''}`;
  },
  find() {
    return `<form class="filters"><label class="full"><span class="sr">Search</span><input type="search" name="q" placeholder="Search words, tags or file names" value="${esc(find.q)}"></label>
      <label>From <input type="date" name="from" value="${find.from}"></label><label>To <input type="date" name="to" value="${find.to}"></label>
      <label>Show <select name="kind">${options([['', 'Events and tasks'], ['event', 'Events only'], ['task', 'Tasks only']], find.kind)}</select></label>
      <label>Tag <select name="tag">${options([['', 'All tags'], ['-', 'No tag'], ...T.tagList().map(t => [t.id, t.name])], find.tag)}</select></label></form><div id="results">${results()}</div>`;
  },
  insights() {
    const [a, b] = period(), s = I.stats(a, b), tl = I.timeline(a, b, range.unit), late = I.overdue(), soon = I.upcoming(14);
    const ok = a <= b;
    return `<form class="filters range"><label>Period <select name="preset">${options([['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['90', 'Last 90 days'], ['365', 'Last 12 months'], ['all', 'All time'], ['custom', 'Choose dates']], range.preset)}</select></label>
      ${range.preset === 'custom' ? `<label>From <input type="date" name="from" value="${a}"></label><label>To <input type="date" name="to" value="${b}"></label>` : ''}
      <label>Group by <select name="unit">${options([['auto', 'Best fit'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month']], range.unit)}</select></label></form>
      ${!ok ? '<p class="note">The start date is after the end date.</p>' : `
      <section class="panel"><h2>Written summary</h2>${showSummary ? I.summary(a, b).map(p => `<p>${esc(p)}</p>`).join('') + '<button class="ghost" data-act="copysum">Copy summary</button>' : `<p class="note">${D.fmt(a)} to ${D.fmt(b)}</p><button class="primary" data-act="summary">Write a summary</button>`}</section>
      <section class="panel"><h2>Diary entries by ${tl.unit}</h2>${bars(tl)}</section>
      <section class="panel"><h2>Tags</h2>${s.tags.length || s.untagged ? hbars([...s.tags.slice(0, 8), ...(s.tags.length > 8 ? [['Other tags', s.tags.slice(8).reduce((n, x) => n + x[1], 0)]] : []), ...(s.untagged ? [['No tag', s.untagged]] : [])]) : '<p class="note">No records in this period.</p>'}</section>
      <section class="panel"><h2>Tasks due in this period</h2>${s.due.length ? `<div class="meter" role="img" aria-label="${s.done.length} of ${s.due.length} done"><i style="width:${s.rate}%"></i></div><p><strong>${s.rate}% done.</strong> ${s.done.length} of ${s.due.length} finished${s.late.length ? `, ${s.late.length} overdue` : ''}.</p>` : '<p class="note">No tasks were due in this period.</p>'}</section>`}
      <section class="panel"><h2>Overdue now</h2>${late.length ? `<ul>${late.slice(0, 10).map(taskRow).join('')}</ul>` : '<p class="note">Nothing is overdue.</p>'}</section>
      <section class="panel"><h2>Due in the next 14 days</h2>${soon.length ? `<ul>${soon.slice(0, 15).map(taskRow).join('')}</ul>` : '<p class="note">Nothing is due.</p>'}</section>`;
  },
  settings() { return '<p class="note">Loading…</p>'; },
};
function period() {
  const t = D.today(), p = range.preset;
  if (p === 'custom') return [range.from || D.addDays(t, -29), range.to || t];
  if (p === 'month') return [t.slice(0, 8) + '01', t];
  if (p === 'all') return [[...db.live('events').map(e => e.event_date), ...db.live('tasks').map(x => x.due_date).filter(Boolean), t].sort()[0], t];
  return [D.addDays(t, 1 - p), t];
}
function bars({ unit, points }) {
  const max = Math.max(...points.map(p => p[1]));
  if (!max) return '<p class="note">No diary entries in this period.</p>';
  const lab = d => unit === 'month' ? D.fmt(d, { month: 'short', year: '2-digit' }) : D.fmt(d, { day: 'numeric', month: 'short' });
  const step = Math.ceil(points.length / 6), long = d => unit === 'month' ? D.fmt(d, { month: 'long', year: 'numeric' }) : (unit === 'week' ? 'Week of ' : '') + D.fmt(d);
  return `<div class="bars"><span class="max">${max}</span>${points.map(([d, n], i) => `<div class="col" tabindex="0" aria-label="${esc(long(d))}: ${n}" data-tip="${esc(long(d))}: ${n}"><i style="height:${n / max * 100}%"></i>${i % step === 0 ? `<span>${lab(d)}</span>` : ''}</div>`).join('')}</div><p class="tip note">Tap a bar to see its count.</p>
    <details><summary>Show as table</summary><table><tr><th>${unit === 'day' ? 'Day' : unit === 'week' ? 'Week from' : 'Month'}</th><th>Entries</th></tr>${points.filter(p => p[1]).map(([d, n]) => `<tr><td>${unit === 'month' ? long(d) : D.fmt(d)}</td><td>${n}</td></tr>`).join('')}</table></details>`;
}
const hbars = list => { const m = Math.max(...list.map(x => x[1])); return `<dl class="hbars">${list.map(([n, v]) => `<dt>${esc(n)}</dt><dd><i style="width:${v / m * 80}%"></i><span>${v}</span></dd>`).join('')}</dl>`; };

function matches() {
  const q = find.q.toLowerCase().split(/\s+/).filter(Boolean);
  return [...(find.kind !== 'task' ? db.live('events') : []), ...(find.kind !== 'event' ? db.live('tasks') : [])].filter(e => {
    const d = e.event_date || e.due_date, tags = (e.tag_ids || []).filter(T.tagName);
    if ((find.from || find.to) && (!d || (find.from && d < find.from) || (find.to && d > find.to))) return false;
    if (find.tag === '-' ? tags.length : find.tag && !tags.includes(find.tag)) return false;
    if (!q.length) return true;
    const hay = [e.text, ...tags.map(T.tagName), ...files(e.id).map(a => a.name)].join(' ').toLowerCase();
    return q.every(w => hay.includes(w));
  }).sort((a, b) => (b.event_date || b.due_date || '').localeCompare(a.event_date || a.due_date || '') || b.entry_timestamp.localeCompare(a.entry_timestamp));
}
function results() {
  const m = matches(), dated = m.filter(e => e.event_date || e.due_date), none = m.filter(e => !(e.event_date || e.due_date));
  if (!m.length) return `<div class="empty"><h2>No matching records</h2><p>Try fewer words, a wider date range, or a different tag.</p></div>`;
  const days = [...byDay(dated)];
  return `<div class="export"><p><strong>${m.length} ${m.length === 1 ? 'record' : 'records'}</strong> Export as</p><div>${[['xlsx', 'Excel'], ['csv', 'CSV'], ['docx', 'Word'], ['pdf', 'PDF'], ['md', 'Markdown'], ['txt', 'Text']].map(([k, n]) => `<button class="chip" data-act="export" data-v="${k}">${n}</button>`).join('')}</div></div>
    ${none.length ? `<section class="group"><h2>No due date</h2><ul>${none.map(taskRow).join('')}</ul></section>` : ''}${days.slice(0, 60).map(([d, l]) => dayBlock(d, l)).join('')}${days.length > 60 ? `<p class="note">Showing the latest 60 days. Exports include all ${m.length} records.</p>` : ''}`;
}
async function settingsView() {
  const l = await lock.get(), bio = await lock.bioAvailable(), linked = await drive.linked(), cf = await db.conflicts(), st = drive.status;
  const np = 'Notification' in window ? Notification.permission : 'none';
  return `
  <section class="panel"><h2>Google Drive</h2>${!drive.configured() ? '<p>Drive sync is not set up yet, so everything is stored only on this device. Add your Google client ID to <code>js/config.js</code>. README step 2 shows how.</p>'
    : linked ? `<p>${esc(syncText(st))}${db.unsynced() ? ` ${db.unsynced()} changes are waiting to sync.` : ''}</p>${st.error ? `<p class="late">${esc(st.error)}</p>` : ''}<div class="go left"><button class="primary" data-act="sync">${st.state === 'signin' ? 'Sign in and sync' : 'Sync now'}</button><button class="ghost" data-act="drivebackup">Save a backup copy in Drive</button><button class="ghost" data-act="signout">Disconnect</button></div>`
      : `<p>Keep your diary in a “${esc(CONFIG.DRIVE_FOLDER)}” folder in your own Google Drive, and the same on every device. The app can only see files it created.</p><button class="primary" data-act="sync">Connect Google Drive</button>`}</section>
  ${cf.length ? `<section class="panel"><h2>Edited on two devices</h2><p>The later edit was kept. Use the other version if you prefer it.</p>${cf.map(c => `<div class="conflict"><p>${c.lost.deleted_at ? 'Deleted on the other device' : `<b>Other version</b> ${esc(c.lost.text)}`}</p><p>${c.kept.deleted_at ? '<b>Now</b> deleted' : `<b>Now</b> ${esc(c.kept.text)}`}</p><div class="go left"><button class="ghost" data-act="cfuse" data-id="${c.id}">${c.lost.deleted_at ? 'Delete it' : 'Use the other version'}</button><button class="ghost" data-act="cfkeep" data-id="${c.id}">Keep as it is</button></div></div>`).join('')}</section>` : ''}
  <section class="panel"><h2>Reminders</h2><p>${np === 'granted' ? 'Notifications are on. They appear while the app is open or in the background.' : np === 'denied' ? 'Notifications are blocked. Allow them in the browser’s site settings.' : np === 'none' ? 'To get notifications on iPhone, add this app to the Home Screen first.' : 'Get a notification when a task is due.'} For reminders when the app is closed, add the task to your calendar from its edit screen, or set up email reminders (README step 5).</p>${np === 'default' ? '<button class="primary" data-act="notif">Turn on notifications</button>' : ''}</section>
  <section class="panel"><h2>App lock</h2><p>${l ? 'A PIN is needed to open the app.' : 'Ask for a PIN when the app opens.'} It keeps people out of the app but does not encrypt the data.</p>
    <div class="go left">${l ? `<button class="ghost" data-act="locknow">Lock now</button>${bio ? `<button class="ghost" data-act="bio">${l.cred ? 'Stop using fingerprint or face' : 'Use fingerprint or face'}</button>` : ''}<button class="ghost" data-act="pinoff">Remove PIN</button>` : '<button class="primary" data-act="pinon">Set a PIN</button>'}</div>
    ${l ? `<label class="row">Lock after leaving the app for <select name="autolock">${options([['0', 'No delay'], ['1', '1 minute'], ['5', '5 minutes'], ['30', '30 minutes']], prefs.autolock)}</select></label>` : ''}</section>
  <section class="panel"><h2>Voice typing</h2><label class="row">Language <select name="lang">${options(LANGS, prefs.lang)}</select></label>${speech.supported ? '' : '<p class="note">This browser has no voice typing. The microphone on your phone’s keyboard works in the entry box.</p>'}</section>
  <section class="panel"><h2>Tags</h2><p>A tag is suggested when an entry contains one of its words.</p>${T.tagList().map(t => `<details class="tagedit"><summary>${esc(t.name)}</summary><label class="stack">Name<input name="tagname" data-id="${esc(t.id)}" value="${esc(t.name)}" maxlength="30"></label><label class="stack">Words, separated by commas<textarea name="tagwords" data-id="${esc(t.id)}" rows="3">${esc((t.keywords || []).join(', '))}</textarea></label><button class="ghost bad" data-act="tagdel" data-id="${esc(t.id)}">Delete tag</button></details>`).join('')}<button class="ghost" data-act="tagnew">New tag</button></section>
  <section class="panel"><h2>Backup file</h2><p>Save all entries, tasks and tags to a file, or bring them back. Restoring adds to what is here and keeps the later version of each record. Attached files are not included.</p><div class="go left"><button class="ghost" data-act="backup">Download backup</button><button class="ghost" data-act="restore">Restore from file</button></div></section>
  <section class="panel"><h2>This device</h2><p>${db.live('events').length} entries, ${db.live('tasks').length} tasks, ${db.live('attachments').length} files.</p><button class="ghost bad" data-act="erase">Erase this device</button></section>`;
}
const drawResults = () => { const r = $('#results'); if (r) r.innerHTML = results(); };

let seq = 0;
async function render(keep) {
  if (!unlocked) return;
  const v = $('#view'), top = v.scrollTop, n = ++seq;
  const typing = v.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if (keep && typing) { if (tab === 'find') drawResults(); return; } // never redraw under the cursor
  const openTags = [...v.querySelectorAll('.tagedit[open] input')].map(i => i.dataset.id);
  const html = tab === 'settings' ? await settingsView() : VIEWS[tab]();
  if (n !== seq || !unlocked) return;
  v.innerHTML = html; v.dataset.tab = tab;
  if (keep) { v.scrollTop = top; for (const i of v.querySelectorAll('.tagedit input')) if (openTags.includes(i.dataset.id)) i.closest('details').open = true; } else v.scrollTop = 0;
  $('#title').textContent = TABS.find(t => t[0] === tab)[1];
  $('nav').innerHTML = `<div class="brand">${esc(CONFIG.APP_NAME)}</div>` + TABS.map(([k, l]) => { const c = k === 'tasks' ? I.overdue().length : 0; return `<button data-act="tab" data-v="${k}"${k === tab ? ' aria-current="page"' : ''}>${icon(k)}<span>${l}</span>${c ? `<em aria-label="${c} overdue">${c}</em>` : ''}</button>`; }).join('');
  const late = I.overdue().length; navigator.setAppBadge && (late ? navigator.setAppBadge(late) : navigator.clearAppBadge()).catch(() => {});
}
const forms = {};
function go(t) {
  tab = t; speech.stop();
  const c = $('#composer'), kind = { diary: 'event', tasks: 'task' }[t];
  c.hidden = !kind;
  for (const k in forms) forms[k].root.hidden = k !== kind;
  if (kind && !forms[kind]) { const box = document.createElement('div'); c.append(box); forms[kind] = new Form(box, blank(kind)); }
  render();
}
function syncText(s) {
  return { off: 'Only on this device', signin: 'Tap to sign in and sync', syncing: 'Syncing…', offline: 'Offline, saved here', error: 'Sync failed', ok: s.at ? `Synced ${new Date(s.at).toTimeString().slice(0, 5)}` : 'Connected' }[s.state];
}
function drawSync() { const b = $('#sync'); b.textContent = syncText(drive.status); b.dataset.state = drive.status.state; if (tab === 'settings') render(true); }

/* ---------- actions ---------- */
let syncTimer; const syncSoon = (ms = 3000) => { clearTimeout(syncTimer); syncTimer = setTimeout(() => drive.sync(), ms); };
async function saveTag(id, patch) { await db.save([['tags', { ...db.mem.tags.get(id), ...patch }]]); }
const ACT = {
  tab: v => go(v), edit: (v, id) => edit(id), toggle: (v, id) => toggle(id), more: () => { shownDays += 60; render(true); },
  ics: () => X.download(new Blob([R.toICS(db.live('tasks').filter(t => t.status !== 'done'))], { type: 'text/calendar' }), 'tasks.ics'),
  export: async v => { const m = matches().reverse(), f = find; const bits = [f.kind && { event: 'events', task: 'tasks' }[f.kind], f.tag && f.tag !== '-' && T.tagName(f.tag), f.q && `“${f.q}”`, (f.from || f.to) && `${f.from ? D.fmt(f.from) : 'start'} to ${f.to ? D.fmt(f.to) : 'today'}`].filter(Boolean); toast(await X.exportAs(v, m, CONFIG.APP_NAME + (bits.length ? ': ' + bits.join(', ') : ''))); },
  summary: () => { showSummary = true; render(true); },
  copysum: async () => { await navigator.clipboard.writeText(I.summary(...period()).join('\n\n')); toast('Summary copied.'); },
  sync: async () => {
    if (!drive.configured() && tab !== 'settings') return go('settings');
    if (!await drive.linked() || drive.status.state === 'signin') await drive.signIn();
    await drive.sync(); if (drive.status.state === 'error') toast(drive.status.error);
  },
  drivebackup: async () => toast(`Saved ${await drive.backupToDrive()} in Drive.`),
  signout: () => confirmBox('Disconnect Google Drive?', 'Your diary stays on this device and in Drive. This device stops syncing until you connect again.', 'Disconnect', async () => { await drive.signOut(); render(); }),
  notif: async () => { await Notification.requestPermission(); render(true); },
  pinon: () => ask('Set a PIN', '4 to 8 digits', p => { ask('Repeat the PIN', 'Same digits again', async q => { if (p !== q) throw new Error('The two PINs did not match. Set it again.'); await lock.setPin(p); toast('PIN set. It is asked for next time the app opens.'); render(true); }, null, PIN, 'Set PIN'); }, null, PIN, 'Next'),
  pinoff: () => confirmBox('Remove the PIN?', 'Anyone using this device will be able to open the diary.', 'Remove PIN', async () => { await lock.remove(); render(true); }),
  bio: async () => { const l = await lock.get(); if (l.cred) await lock.removeBio(); else { try { await lock.addBio(CONFIG.APP_NAME); } catch { throw new Error('Fingerprint or face was not set up.'); } } render(true); },
  locknow: () => showLock(),
  tagnew: () => ask('New tag', 'Tag name', async v => { await makeTag(v); render(true); }),
  tagdel: (v, id) => confirmBox(`Delete the tag ${T.tagName(id)}?`, 'Entries keep their text and lose only this tag.', 'Delete tag', () => db.save([['tags', db.tombstone(db.mem.tags.get(id))]])),
  backup: () => X.download(new Blob([JSON.stringify(drive.snapshot(), null, 1)], { type: 'application/json' }), `dkdiary-backup-${D.today()}.json`),
  restore: () => pick(async ([f]) => { try { let d; try { d = JSON.parse(await f.text()); } catch { d = null; } await drive.absorb(drive.check(d)); toast('Backup restored.'); render(); syncSoon(0); } catch (e) { fail(e); } }, '.json'),
  erase: () => confirmBox('Erase this device?', (db.unsynced() ? `${db.unsynced()} changes are not in Google Drive and will be lost. ` : '') + 'All entries on this device are removed. Copies in Google Drive stay.', 'Erase', async () => { await db.eraseDevice(); location.reload(); }),
  cfuse: async (v, id) => { const c = (await db.conflicts()).find(x => x.id === id); await db.save([[c.store, c.lost]]); await db.conflictDel(id); toast('Other version restored.'); render(true); },
  cfkeep: async (v, id) => { await db.conflictDel(id); render(true); },
};
const PIN = 'inputmode="numeric" pattern="[0-9]{4,8}" title="4 to 8 digits" type="password" minlength="4"';

/* ---------- lock screen ---------- */
async function showLock() {
  unlocked = false; seq++;
  $('#app').hidden = true; $('#view').innerHTML = ''; if ($('#dlg').open) $('#dlg').close();
  document.querySelectorAll('dialog.small').forEach(d => d.remove());
  const l = await lock.get(), box = $('#lock'); box.hidden = false;
  box.innerHTML = `<form><h1>${esc(CONFIG.APP_NAME)}</h1><label class="stack">Enter your PIN<input type="password" inputmode="numeric" autocomplete="off" maxlength="8"></label><p class="late" role="alert"></p><button class="primary">Open</button>${l.cred ? '<button type="button" class="ghost" id="bio">Use fingerprint or face</button>' : ''}<button type="button" class="link" id="forgot">Forgot PIN</button></form>`;
  const inp = box.querySelector('input'), msg = box.querySelector('[role=alert]'); inp.focus();
  box.querySelector('form').onsubmit = async e => { e.preventDefault(); const r = await lock.tryPin(inp.value); if (r.ok) return enter(); inp.value = ''; msg.textContent = r.wait ? `Too many tries. Wait ${r.wait} seconds.` : 'That PIN is not right.'; };
  const bio = async () => { try { if (await lock.tryBio()) enter(); } catch { msg.textContent = 'Not recognised. Enter your PIN.'; } };
  if (l.cred) { box.querySelector('#bio').onclick = bio; }
  box.querySelector('#forgot').onclick = async () => {
    const n = db.unsynced(), linked = await drive.linked();
    confirmBox('Reset the app on this device?', `A PIN cannot be recovered. Resetting erases the diary on this device. ${linked ? (n ? `${n} changes have not reached Google Drive and will be lost. The rest comes back when you connect Drive again.` : 'Everything comes back when you connect Google Drive again.') : 'Google Drive is not connected, so everything will be lost for good.'}`, 'Erase and reset', async () => { await db.eraseDevice(); location.reload(); });
  };
}
function enter() {
  unlocked = true; $('#lock').hidden = true; $('#lock').innerHTML = ''; $('#app').hidden = false;
  const q = new URLSearchParams(location.search), shared = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n');
  if (location.search) history.replaceState(null, '', location.pathname);
  const kind = q.get('new') || (shared && 'event');
  go(kind ? (kind === 'task' ? 'tasks' : 'diary') : q.get('tab') === 'tasks' ? 'tasks' : tab);
  if (kind) { const f = forms[kind === 'task' ? 'task' : 'event']; if (shared) { f.ta.value = shared; f.ta.oninput(); } f.ta.focus(); if (q.get('voice')) f.voice(); }
  tick(); syncSoon(0);
}
const tick = () => { if (unlocked) R.checkDue(h => toast(h.length === 1 ? `Reminder: ${h[0].text.split('\n')[0]}` : `${h.length} tasks need attention.`, 'Open', () => h.length === 1 ? edit(h[0].id) : go('tasks'))).catch(console.error); };

/* ---------- start ---------- */
async function boot() {
  try { await db.open(); } catch (e) { $('#app').hidden = false; $('#view').innerHTML = '<div class="empty"><h2>Storage is not available</h2><p>The browser blocked saving on this device. Private windows often do this. Open the app in a normal window.</p></div>'; return; }
  prefs = { ...prefs, ...await db.kvGet('prefs') };
  await T.seedTags(); await drive.init();
  document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.closest('dialog')) Promise.resolve().then(() => ACT[b.dataset.act](b.dataset.v, b.dataset.id)).catch(fail); });
  const v = $('#view');
  v.addEventListener('submit', e => e.preventDefault());
  v.addEventListener('input', e => { if (tab === 'find' && e.target.name in find) { find[e.target.name] = e.target.value; drawResults(); } });
  v.addEventListener('toggle', e => { if (e.target.id === 'done') doneOpen = e.target.open; }, true);
  const tip = e => { const c = e.target.closest?.('[data-tip]'); if (c) v.querySelector('.tip').textContent = c.dataset.tip; };
  v.addEventListener('pointerover', tip); v.addEventListener('focusin', tip); v.addEventListener('click', tip);
  v.addEventListener('change', async e => {
    const { name, value } = e.target, id = e.target.dataset.id;
    if (tab === 'insights' && name in range) { const p = period(); if (name === 'preset' && value === 'custom') [range.from, range.to] = p; range[name] = value; e.target.blur(); render(true); }
    if (name === 'lang' || name === 'autolock') { prefs[name] = value; await db.kvSet('prefs', prefs); }
    if (name === 'tagname' && value.trim()) await saveTag(id, { name: value.trim() });
    if (name === 'tagwords') await saveTag(id, { keywords: value.split(',').map(s => s.trim()).filter(Boolean) });
  });
  db.onChange(c => { render(true); if (c.local) syncSoon(); });
  drive.onStatus(drawSync); drawSync();
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { hiddenAt = Date.now(); drive.sync(); return; }
    if (unlocked && await lock.get() && Date.now() - hiddenAt >= prefs.autolock * 6e4) return showLock();
    tick(); syncSoon(300);
  });
  addEventListener('online', () => syncSoon(300)); addEventListener('offline', () => drive.sync());
  setInterval(tick, 20000); setInterval(() => { if (!document.hidden) drive.sync(); }, 120000);
  let day = D.today(); setInterval(() => { if (D.today() !== day) { day = D.today(); for (const k in forms) if (!forms[k].s.text) forms[k].reset(); render(true); } }, 60000);
  await lock.get() ? showLock() : enter();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'tasks' && unlocked) go('tasks'); });
    const reg = await navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline mode is unavailable', e));
    const offer = w => { if (w && navigator.serviceWorker.controller) toast('A new version is ready.', 'Update', () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); w.postMessage('update'); }); };
    if (reg) { offer(reg.waiting); reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => w.state === 'installed' && offer(w)); }); }
  }
}
boot();
