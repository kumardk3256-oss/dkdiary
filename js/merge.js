// Conflict handling, kept as a pure function so it can be tested on its own.
//
// Each record carries updated_at. Two local-only marks never leave the device:
//   _dirty  changed here since the last sync
//   _base   the updated_at both sides agreed on at the last sync
// If only one side changed, that side wins, whatever the device clocks say.
// If both changed, the later edit wins and the other is returned as a conflict
// so the app can keep it for the user to restore.

export const STORES = ['events', 'tasks', 'tags', 'reminders', 'attachments'];
export const strip = r => Object.fromEntries(Object.entries(r).filter(([k]) => k[0] !== '_'));
const same = (a, b) => JSON.stringify(sorted(strip(a))) === JSON.stringify(sorted(strip(b)));
function sorted(o) {
  if (Array.isArray(o)) return o.map(sorted);
  return o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sorted(o[k])])) : o;
}
const later = (a, b) => a.updated_at !== b.updated_at ? a.updated_at > b.updated_at : (a.device_id || '') > (b.device_id || '');

export function mergeStore(local, remote) {
  const write = [], conflicts = [];
  let push = false;
  const seen = new Set();
  for (const r of remote) {
    seen.add(r.id);
    const l = local.get(r.id);
    if (!l) { write.push({ ...r, _base: r.updated_at }); continue; }
    if (same(l, r)) { if (l._dirty || l._base !== r.updated_at) write.push({ ...r, _base: r.updated_at }); continue; }
    if (l._dirty && r.updated_at === l._base) { push = true; continue; }     // changed only here
    if (!l._dirty) {                                                          // changed only there…
      if (later(r, l)) write.push({ ...r, _base: r.updated_at }); else push = true; // …or our upload was lost: send again
      continue;
    }
    const mine = later(l, r);                                                 // changed on both
    conflicts.push({ kept: strip(mine ? l : r), lost: strip(mine ? r : l) });
    if (mine) { push = true; write.push({ ...l, _base: r.updated_at }); } else write.push({ ...r, _base: r.updated_at });
  }
  for (const [id] of local) if (!seen.has(id)) push = true;
  return { write, conflicts, push };
}
