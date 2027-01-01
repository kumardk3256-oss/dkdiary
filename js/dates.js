// Local-date helpers and the natural-language date parser.
// Dates are plain 'YYYY-MM-DD' strings in the user's own time zone, so an entry
// never shifts by a day when a device changes zone.

const pad = n => String(n).padStart(2, '0');
export const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => toISO(new Date());
export const addDays = (iso, n) => { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
export const daysBetween = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 864e5);
export const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
export function addMonths(iso, n, anchorDay) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1), Y = t.getFullYear(), M = t.getMonth() + 1;
  return `${Y}-${pad(M)}-${pad(Math.min(anchorDay || d, daysInMonth(Y, M)))}`;
}
export const fmt = (iso, o = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) =>
  fromISO(iso).toLocaleDateString('en-IN', o);
export function relative(iso, base = today()) {
  const n = daysBetween(base, iso);
  if (n === 0) return 'Today';
  if (n === -1) return 'Yesterday';
  if (n === 1) return 'Tomorrow';
  return fmt(iso, { weekday: 'short', day: 'numeric', month: 'short', ...(iso.slice(0, 4) !== base.slice(0, 4) && { year: 'numeric' }) });
}

const MONTHS = {};
[['january', 'jan', 'जनवरी'], ['february', 'feb', 'फरवरी', 'फ़रवरी'], ['march', 'mar', 'मार्च'], ['april', 'apr', 'अप्रैल'],
 ['may', 'मई'], ['june', 'jun', 'जून'], ['july', 'jul', 'जुलाई'], ['august', 'aug', 'अगस्त'],
 ['september', 'sept', 'sep', 'सितंबर', 'सितम्बर'], ['october', 'oct', 'अक्टूबर', 'अक्तूबर'],
 ['november', 'nov', 'नवंबर', 'नवम्बर'], ['december', 'dec', 'दिसंबर', 'दिसम्बर']]
  .forEach((a, i) => a.forEach(w => { MONTHS[w] = i + 1; }));
const DAYS = {};
[['sunday', 'ravivar', 'itwar', 'रविवार', 'इतवार'], ['monday', 'somvar', 'somwar', 'सोमवार'], ['tuesday', 'mangalvar', 'mangalwar', 'मंगलवार'],
 ['wednesday', 'budhvar', 'budhwar', 'बुधवार'], ['thursday', 'guruvar', 'guruwar', 'गुरुवार', 'गुरूवार'],
 ['friday', 'shukravar', 'shukrawar', 'शुक्रवार'], ['saturday', 'shanivar', 'shaniwar', 'शनिवार']]
  .forEach((a, i) => a.forEach(w => { DAYS[w] = i; }));
// Short forms ("sat", "sun") are ordinary words too, so they only count after on/last/next/this.
const DAYS_SHORT = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, ek: 1, do: 2, teen: 3, char: 4, paanch: 5, 'a couple of': 2, 'couple of': 2 };

const alt = o => Object.keys(o).sort((a, b) => b.length - a.length).join('|');
const M = alt(MONTHS), D = alt(DAYS), DS = alt(DAYS_SHORT);
const B = '(?<![\\p{L}\\p{M}\\p{N}])', E = '(?![\\p{L}\\p{M}\\p{N}])'; // word edges that also work for Hindi
const rx = s => new RegExp(B + '(?:' + s + ')' + E, 'giu');
const num = s => NUM[s.toLowerCase()] ?? Number(s);
const N = `(\\d{1,3}|${alt(NUM)})`;

function make(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || y < 1900 || y > 2200 || d > daysInMonth(y, m)) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
function year(s) { if (!s) return null; s = s.replace(/['’]/, ''); return s.length === 2 ? 2000 + +s : +s; }

// No year given: diary entries look back, tasks look ahead.
function nearestYear(m, d, base, future) {
  const y0 = +base.slice(0, 4);
  for (let i = 0; i < 9; i++) {
    const c = make(future ? y0 + i : y0 - i, m, d);
    if (c && (future ? c >= base : c <= base)) return c;
  }
  return null;
}
function weekday(target, word, base, future) {
  const cur = fromISO(base).getDay();
  const back = (cur - target + 7) % 7, fwd = (target - cur + 7) % 7;
  if (/^(last|past|previous|pichhle|pichle|पिछले)$/i.test(word)) return addDays(base, -(back || 7));
  if (/^(next|coming|agle|अगले)$/i.test(word)) return addDays(base, fwd || 7);
  if (/^this$/i.test(word)) return addDays(base, ((target + 6) % 7) - ((cur + 6) % 7)); // same Mon–Sun week
  return addDays(base, future ? fwd : -back);
}

const RULES = [
  ['(\\d{4})-(\\d{1,2})-(\\d{1,2})', m => make(+m[1], +m[2], +m[3])],
  // Day first, as written in India. 12/25/2026 is still understood.
  ['(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4})|(\\d{1,2})[/-](\\d{1,2})[/-](\\d{2})', m => {
    const [d, mo, y] = m[1] ? [+m[1], +m[2], +m[3]] : [+m[4], +m[5], 2000 + +m[6]];
    return mo > 12 && d <= 12 ? make(y, d, mo) : make(y, mo, d);
  }],
  [`(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${M})(?!\\s+(?:be|have|not|also)(?!\\p{L}))\\.?(?:,?\\s*(\\d{4}|['’]\\d{2}))?`, (m, b, f) => {
    const mo = MONTHS[m[2].toLowerCase()];
    return m[3] ? make(year(m[3]), mo, +m[1]) : nearestYear(mo, +m[1], b, f);
  }],
  [`(${M})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d|:|\\s*[ap]\\.?m)(?:,?\\s*(\\d{4}))?`, (m, b, f) => {
    const mo = MONTHS[m[1].toLowerCase()];
    return m[3] ? make(+m[3], mo, +m[2]) : nearestYear(mo, +m[2], b, f);
  }],
  [`(?<!\\d(?:st|nd|rd|th)?\\s*)(${M})\\s+(\\d{4})`, m => make(+m[2], MONTHS[m[1].toLowerCase()], 1)],
  ['on\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)', (m, b, f) => {
    let c = b.slice(0, 8) + '01';
    for (let i = 0; i < 4; i++, c = addMonths(c, f ? 1 : -1)) {
      const r = make(+c.slice(0, 4), +c.slice(5, 7), +m[1]);
      if (r && (f ? r >= b : r <= b)) return r;
    }
    return null;
  }],
  ['day\\s+before\\s+yesterday', (m, b) => addDays(b, -2)],
  ['day\\s+after\\s+tomorrow', (m, b) => addDays(b, 2)],
  ['yesterday|last\\s+night', (m, b) => addDays(b, -1)],
  ['tomorrow', (m, b) => addDays(b, 1)],
  ['today|tonight|this\\s+(?:morning|afternoon|evening)|aaj|आज', (m, b) => b],
  // Hindi "kal" means both yesterday and tomorrow; the tab you are in decides.
  ['kal|कल', (m, b, f) => addDays(b, f ? 1 : -1)],
  ['parso|parson|परसों|परसो', (m, b, f) => addDays(b, f ? 2 : -2)],
  [`${N}\\s+(days?|weeks?|months?|years?|din|दिन)\\s+(?:ago|back|before|pehle|pahle|पहले)`, (m, b) => shift(b, -num(m[1]), m[2])],
  [`(?:in|after|within)\\s+${N}\\s+(days?|weeks?|months?|years?)`, (m, b, f) => f ? shift(b, num(m[1]), m[2]) : null],
  ['(last|next)\\s+(week|month|year)', (m, b) => shift(b, /last/i.test(m[1]) ? -1 : 1, m[2])],
  [`(?:on\\s+)?(?:(last|past|previous|next|coming|this|pichhle|pichle|agle|पिछले|अगले)\\s+)?(${D})`, (m, b, f) => weekday(DAYS[m[2].toLowerCase()], m[1] || '', b, f)],
  [`(on|last|past|next|coming|this)\\s+(${DS})`, (m, b, f) => weekday(DAYS_SHORT[m[2].toLowerCase()], m[1], b, f)],
].map(([s, fn]) => [rx(s), fn]);

function shift(b, n, unit) {
  const u = unit.toLowerCase();
  if (u.startsWith('week')) return addDays(b, 7 * n);
  if (u.startsWith('month')) return addMonths(b, n);
  if (u.startsWith('year')) return addMonths(b, 12 * n);
  return addDays(b, n);
}

/** Every date mentioned, in reading order: [{date, text, start, end}] */
export function findDates(text, { base = today(), future = false } = {}) {
  const hits = [];
  for (const [re, fn] of RULES) {
    for (const m of text.matchAll(re)) {
      const date = fn(m, base, future);
      if (date) hits.push({ date, text: m[0].trim(), start: m.index, end: m.index + m[0].length });
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  for (const h of hits) {
    const p = out[out.length - 1];
    if (p && h.start < p.end) { if (h.end - h.start > p.end - p.start) out[out.length - 1] = h; } else out.push(h);
  }
  return out;
}

const T12 = rx('(\\d{1,2})(?:[:.](\\d{2}))?\\s*([ap])\\.?m\\.?'), T24 = rx('([01]?\\d|2[0-3]):([0-5]\\d)');
export function findTime(text) {
  for (const m of text.matchAll(T12)) {
    const h = +m[1], mi = +(m[2] || 0);
    if (h >= 1 && h <= 12 && mi < 60) return `${pad(h % 12 + (/p/i.test(m[3]) ? 12 : 0))}:${pad(mi)}`;
  }
  const m = [...text.matchAll(T24)][0];
  if (m) return `${pad(+m[1])}:${m[2]}`;
  if (rx('noon').test(text)) return '12:00';
  return null;
}

/** "every day", "every Monday", "every month" → repeat rule for tasks */
export function findRepeat(text) {
  if (rx('every\\s*day|har\\s+din|हर\\s+दिन|रोज़?').test(text)) return 'daily';
  if (rx(`every\\s+(?:week|${D}|${DS})`).test(text)) return 'weekly';
  if (rx('every\\s+month|har\\s+mahine|हर\\s+महीने').test(text)) return 'monthly';
  return null;
}

/** Next date of a repeating task, always after both its due date and today. */
export function nextDue(due, repeat, anchorDay, base = today()) {
  let d = due, i = 0;
  do {
    i++;
    d = repeat === 'daily' ? addDays(due, i) : repeat === 'weekly' ? addDays(due, 7 * i) : addMonths(due, i, anchorDay);
  } while (d <= base);
  return d;
}
