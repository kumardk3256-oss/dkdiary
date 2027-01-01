// Tags and keyword-based tag suggestions. Keywords are editable in Settings.
import { mem, writeRaw, live } from './db.js';

const SEED = {
  Work: 'office, meeting, project, boss, manager, client, shift, plant, site, report, presentation, deadline, inspection, contractor, tender, audit, training, colleague, ऑफिस, मीटिंग',
  Personal: 'friend, hobby, book, movie, cricket, garden, home, house, repair',
  Family: 'son, daughter, wife, husband, mother, father, mom, dad, papa, mummy, brother, sister, parents, school, birthday, anniversary, wedding, परिवार, बेटा, बेटी, शादी',
  Health: 'doctor, hospital, medicine, clinic, dentist, gym, walk, yoga, fever, checkup, blood test, डॉक्टर, दवा, अस्पताल',
  Finance: 'bank, salary, loan, emi, invoice, bill, insurance, tax, rent, payment, paid, invest, policy, ₹, rs, बैंक',
  Travel: 'flight, train, trip, travel, hotel, ticket, airport, station, journey, vacation, holiday, यात्रा, ट्रेन',
};
export async function seedTags() {
  // Fixed ids and updated_at 0: a second device never duplicates or overwrites edited tags.
  const rows = Object.entries(SEED).map(([name, k]) => ({ id: 'tag_' + name.toLowerCase(), name, keywords: k.split(', '), created_at: '2026-01-01T00:00:00.000Z', updated_at: 0 }))
    .filter(t => !mem.tags.has(t.id));
  await writeRaw(rows.map(r => ['tags', r]));
}
export const tagList = () => live('tags').sort((a, b) => a.name.localeCompare(b.name));
export const tagName = id => { const t = mem.tags.get(id); return t && !t.deleted_at ? t.name : null; };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function suggestTags(text) {
  const out = [];
  for (const t of tagList()) {
    const words = [t.name, ...(t.keywords || [])].filter(Boolean);
    const n = words.filter(w => new RegExp(`(?<![\\p{L}\\p{M}])${esc(w)}(?:s|es)?(?![\\p{L}\\p{M}])`, 'iu').test(text)).length;
    if (n) out.push([t.id, n]);
  }
  return out.sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
}
