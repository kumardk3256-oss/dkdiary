// Reminders: notifications while the app is open, and calendar files for everything else.
import { live, mem, kvGet, kvSet } from './db.js';
import { addDays, addMonths, fromISO } from './dates.js';
import { CONFIG } from './config.js';

export const LEADS = [['', 'No reminder'], ['0', 'At the time'], ['10', '10 min before'], ['60', '1 hour before'], ['1440', '1 day before'], ['2880', '2 days before']];
const at = t => { const d = fromISO(t.due_date), [h, m] = (t.due_time || '09:00').split(':'); d.setHours(+h, +m); return d; };
export const dueAt = at;
export const remindAt = (t, lead) => new Date(at(t).getTime() - lead * 6e4).toISOString();
export const reminderOf = id => { const r = mem.reminders.get('rem_' + id); return r && !r.deleted_at ? r : null; };

export async function checkDue(show) {
  const fired = await kvGet('fired') || {}, now = Date.now(), hits = [];
  for (const r of live('reminders')) {
    const t = mem.tasks.get(r.task_id), key = r.id + '@' + r.remind_at;
    if (!t || t.deleted_at || t.status === 'done' || fired[key] || Date.parse(r.remind_at) > now) continue;
    fired[key] = now; hits.push(t);
  }
  if (!hits.length) return;
  for (const k in fired) if (now - fired[k] > 400 * 864e5) delete fired[k];
  await kvSet('fired', fired);
  show(hits);
  if ('Notification' in window && Notification.permission === 'granted') {
    const reg = await navigator.serviceWorker?.getRegistration();
    const locked = !!await kvGet('lock');
    for (const t of hits.slice(0, 5)) {
      const o = { body: locked ? 'A task is due. Open the app to see it.' : t.text, tag: t.id, icon: 'icons/icon-192.png', badge: 'icons/badge.png', data: { tab: 'tasks' } };
      reg ? reg.showNotification('Task reminder', o) : new Notification('Task reminder', o);
    }
  }
}

const RR = { daily: 'FREQ=DAILY', weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY' };
function rrule(t) {
  if (!t.repeat || t.repeat === 'none') return '';
  const d = t.repeat_anchor_day || 0;
  // 29th–31st: calendars skip short months unless told to use the last matching day.
  return RR[t.repeat] + (t.repeat === 'monthly' && d > 28 ? `;BYMONTHDAY=${Array.from({ length: d - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1` : '');
}
const compact = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, 0)}${String(d.getDate()).padStart(2, 0)}`;
const stamp = d => `${compact(d)}T${String(d.getHours()).padStart(2, 0)}${String(d.getMinutes()).padStart(2, 0)}00`;
const esc = s => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(l) { // max 75 bytes a line, never splitting a character
  const enc = new TextEncoder(); let out = '', n = 0;
  for (const c of l) { const b = enc.encode(c).length; if (n + b > 74) { out += '\r\n '; n = 1; } out += c; n += b; }
  return out;
}
export function toICS(tasks) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${CONFIG.APP_NAME}//EN`, 'CALSCALE:GREGORIAN'];
  const now = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  for (const t of tasks.filter(t => t.due_date)) {
    const s = at(t), title = t.text.split('\n')[0], rem = reminderOf(t.id), rr = rrule(t);
    L.push('BEGIN:VEVENT', `UID:${t.series_id || t.id}@roznamcha`, `DTSTAMP:${now}`, `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(t.text)}`);
    if (t.due_time) L.push(`DTSTART:${stamp(s)}`, `DTEND:${stamp(new Date(+s + 18e5))}`);
    else L.push(`DTSTART;VALUE=DATE:${compact(s)}`, `DTEND;VALUE=DATE:${compact(fromISO(addDays(t.due_date, 1)))}`);
    if (rr) L.push('RRULE:' + rr);
    if (rem) {
      const m = t.due_time ? rem.lead_minutes : rem.lead_minutes - 540; // all-day events start at midnight; remind at 9:00
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title)}`, `TRIGGER:${m > 0 ? '-' : ''}PT${Math.abs(m)}M`, 'END:VALARM');
    }
    L.push('END:VEVENT');
  }
  return [...L, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
export function googleCalendarLink(t) {
  const s = at(t), rr = rrule(t);
  const dates = t.due_time ? `${stamp(s)}/${stamp(new Date(+s + 18e5))}` : `${compact(s)}/${compact(fromISO(addDays(t.due_date, 1)))}`;
  return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: t.text.split('\n')[0], details: t.text, dates,
    ctz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(rr && { recur: 'RRULE:' + rr }) });
}
