// Numbers for the Insights tab and a written summary, all worked out on the device.
import { live } from './db.js';
import { tagName } from './tags.js';
import { addDays, addMonths, daysBetween, fromISO, fmt, today } from './dates.js';

export const inRange = (d, a, b) => d && d >= a && d <= b;
const localDay = iso => new Date(iso).toLocaleDateString('en-CA');
export const overdue = () => live('tasks').filter(t => t.status !== 'done' && t.due_date && t.due_date < today()).sort((a, b) => a.due_date < b.due_date ? -1 : 1);
export const upcoming = (days = 7) => live('tasks').filter(t => t.status !== 'done' && inRange(t.due_date, today(), addDays(today(), days))).sort((a, b) => a.due_date + (a.due_time || '') < b.due_date + (b.due_time || '') ? -1 : 1);

const bucketStart = (iso, unit) => unit === 'day' ? iso : unit === 'week' ? addDays(iso, -((fromISO(iso).getDay() + 6) % 7)) : iso.slice(0, 8) + '01';
export function timeline(from, to, unit) {
  const n = daysBetween(from, to) + 1;
  if (unit === 'auto') unit = n <= 31 ? 'day' : n <= 182 ? 'week' : 'month';
  if (unit === 'day' && n > 92) unit = 'week';
  if (unit === 'week' && n > 550) unit = 'month';
  const out = new Map();
  for (let d = bucketStart(from, unit); d <= to; d = unit === 'day' ? addDays(d, 1) : unit === 'week' ? addDays(d, 7) : addMonths(d, 1)) out.set(d, 0);
  for (const e of live('events')) if (inRange(e.event_date, from, to)) { const k = bucketStart(e.event_date, unit); out.set(k, out.get(k) + 1); }
  return { unit, points: [...out] };
}
export function stats(from, to) {
  const ev = live('events').filter(e => inRange(e.event_date, from, to));
  const due = live('tasks').filter(t => inRange(t.due_date, from, to));
  const done = due.filter(t => t.status === 'done');
  const completed = live('tasks').filter(t => t.completed_at && inRange(localDay(t.completed_at), from, to));
  const tags = {};
  let untagged = 0;
  for (const e of [...ev, ...due]) { const names = (e.tag_ids || []).map(tagName).filter(Boolean); if (!names.length) untagged++; for (const n of names) tags[n] = (tags[n] || 0) + 1; }
  const days = {}; for (const e of ev) days[e.event_date] = (days[e.event_date] || 0) + 1;
  return { ev, due, done, completed, late: due.filter(t => t.status !== 'done' && t.due_date < today()), untagged,
    tags: Object.entries(tags).sort((a, b) => b[1] - a[1]), days, rate: due.length ? Math.round(done.length / due.length * 100) : null };
}
const pl = (n, w) => `${n} ${n === 1 ? w : (/[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's')}`;
const quote = s => { s = s.split('\n')[0]; return `“${s.length > 70 ? s.slice(0, 67).trimEnd() + '…' : s}”`; };
export function summary(from, to) {
  const s = stats(from, to), len = daysBetween(from, to) + 1, pTo = addDays(from, -1), p = stats(addDays(from, -len), pTo);
  const out = [], n = s.ev.length, active = Object.keys(s.days).length;
  if (!n && !s.due.length && !s.completed.length) return [`Nothing is recorded between ${fmt(from)} and ${fmt(to)}.`];
  if (n) {
    let a = `You wrote ${pl(n, 'diary entry')} on ${pl(active, 'day')} out of ${len}.`;
    if (p.ev.length) { const d = n - p.ev.length; a += d ? ` That is ${Math.abs(d)} ${d > 0 ? 'more' : 'fewer'} than in the ${len} days before.` : ` That is the same as in the ${len} days before.`; }
    const top = Object.entries(s.days).sort((a, b) => b[1] - a[1])[0];
    if (top[1] > 1) a += ` The fullest day was ${fmt(top[0])}, with ${pl(top[1], 'entry')}.`;
    out.push(a);
  } else out.push('There are no diary entries in this period.');
  if (s.tags.length) {
    const [t, c] = s.tags[0], before = Object.fromEntries(p.tags), tot = n + s.due.length;
    let a = `${t} came up most, in ${c} of ${tot} records` + (s.tags[1] ? `, followed by ${s.tags[1][0]} with ${s.tags[1][1]}.` : '.');
    const up = s.tags.map(([k, v]) => [k, v - (before[k] || 0)]).sort((a, b) => b[1] - a[1])[0];
    if (p.ev.length + p.due.length && up[1] >= 2 && up[0] !== t) a += ` ${up[0]} grew the most, up ${up[1]} on the period before.`;
    out.push(a);
  }
  if (s.due.length) {
    let a = `Of ${pl(s.due.length, 'task')} due in this period, ${s.done.length} ${s.done.length === 1 ? 'is' : 'are'} done (${s.rate}%).`;
    if (p.rate !== null && p.rate !== s.rate) a += ` It was ${p.rate}% in the period before.`;
    if (s.late.length) a += ` ${s.late.length} ${s.late.length === 1 ? 'is' : 'are'} overdue, the oldest being ${quote(s.late.sort((a, b) => a.due_date < b.due_date ? -1 : 1)[0].text)}.`;
    out.push(a);
  }
  const hi = [...s.ev].sort((a, b) => b.text.length - a.text.length).slice(0, 3).sort((a, b) => a.event_date < b.event_date ? -1 : 1);
  if (n > 3) out.push('Longest entries: ' + hi.map(e => `${fmt(e.event_date, { day: 'numeric', month: 'short' })}, ${quote(e.text)}`).join('; ') + '.');
  return out;
}
export function onThisDay() {
  const t = today();
  return live('events').filter(e => e.event_date.slice(5) === t.slice(5) && e.event_date < t).sort((a, b) => a.event_date < b.event_date ? 1 : -1);
}
