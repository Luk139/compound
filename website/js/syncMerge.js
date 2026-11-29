/**
 * syncMerge.js
 * ------------------------------------------------------------------
 * Phone, website and any other device all write the same single
 * backup document in Firestore. Before this file, every write simply
 * replaced the whole document ("last write wins"), so an out-of-date
 * device (an iPhone resumed from the background, a laptop tab that
 * slept) could overwrite what another device had just added, e.g. a
 * food entry made on the website vanishing after the phone saved.
 *
 * merge3(base, local, remote) is a three-way merge:
 *   base   - the cloud copy this device last saw (pushed or pulled)
 *   local  - what this device has now
 *   remote - what the cloud has now
 * For collections of records (habits, foodNotes, sessions, ...) it
 * merges record by record: whatever changed on only one side wins,
 * additions from both sides are kept, a deletion on one side wins
 * unless the other side edited that record meanwhile. If both sides
 * changed the same record differently, this device's version wins.
 *
 * normalizeFoodNotes(data) keeps food at one note per day: several
 * notes on the same day (older website entries) are combined into one,
 * text joined line by line, kcal/macros added up. Nothing is lost.
 *
 * No imports, so the exact same file runs on the phone (www/js/data)
 * and the website (website/js). GENERATED COPY in both places - edit
 * both together.
 * ------------------------------------------------------------------
 */

/** Keys that belong to this device only and are never taken from another device. */
const LOCAL_ONLY_KEYS = ['draft'];

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function same(a, b) {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
/** A map like { id1: {...}, id2: {...} } - merged record by record. */
function isRecordMap(...vals) {
  const present = vals.filter(v => v !== undefined && v !== null);
  return present.length > 0 && present.every(v => isPlainObject(v) && Object.values(v).every(isPlainObject));
}
/** One value, three versions: take the side that changed; both changed -> local (or `both`). */
function pick(b, l, r, both) {
  if (same(l, r)) return l;
  if (same(l, b)) return r; // only remote changed (or deleted)
  if (same(r, b)) return l; // only local changed (or deleted)
  // both changed: an edit beats a deletion, otherwise combine if we know how, else this device wins
  if (l === undefined) return r;
  if (r === undefined) return l;
  return both ? both(b, l, r) : l;
}

/** The day's food note edited on two devices at once (lines added on the phone AND on the website):
 *  keep the lines both sides added, drop lines either side removed, and add up the macro changes. */
export function mergeFoodNote(b, l, r) {
  const lines = (n) => String((n && n.text) || '').split('\n').map(x => x.trim()).filter(Boolean);
  const bl = lines(b), ll = lines(l), rl = lines(r);
  const kept = ll.filter(x => !(bl.includes(x) && !rl.includes(x)));
  const added = rl.filter(x => !ll.includes(x) && !bl.includes(x));
  const out = { ...l, text: [...kept, ...added].join('\n') };
  ['calories', 'protein', 'carbs', 'fat'].forEach(f => {
    const nb = b && b[f], nl = l[f], nr = r[f];
    if (nl == null && nr == null) { out[f] = null; return; }
    out[f] = Math.max(0, (Number(nl) || 0) + (Number(nr) || 0) - (Number(nb) || 0));
  });
  return out;
}
const COMBINE = { foodNotes: mergeFoodNote };

export function merge3(base, local, remote) {
  base = isPlainObject(base) ? base : {};
  local = isPlainObject(local) ? local : {};
  remote = isPlainObject(remote) ? remote : {};
  const out = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  for (const k of keys) {
    if (LOCAL_ONLY_KEYS.includes(k)) { if (local[k] !== undefined) out[k] = local[k]; continue; }
    const b = base[k], l = local[k], r = remote[k];
    if (isRecordMap(b, l, r)) {
      const bm = isPlainObject(b) ? b : {}, lm = isPlainObject(l) ? l : {}, rm = isPlainObject(r) ? r : {};
      const merged = {};
      const ids = new Set([...Object.keys(bm), ...Object.keys(lm), ...Object.keys(rm)]);
      for (const id of ids) {
        const v = pick(bm[id], lm[id], rm[id], COMBINE[k]);
        if (v !== undefined) merged[id] = v;
      }
      out[k] = merged;
    } else {
      const v = pick(b, l, r);
      if (v !== undefined) out[k] = v;
    }
  }
  return out;
}

/** True when two backups hold the same data (draft ignored). */
export function sameData(a, b) {
  const strip = (o) => { const c = { ...(o || {}) }; LOCAL_ONLY_KEYS.forEach(k => delete c[k]); return c; };
  return same(strip(a), strip(b));
}

/**
 * Combines several food notes of the same day into one (in place). Deterministic, so every
 * device that runs it produces the identical result: the note with the smallest id stays, the
 * others' text is appended in id order, macros are summed (left empty only if all were empty).
 * Returns true if anything changed.
 */
export function normalizeFoodNotes(data) {
  if (!data || !isPlainObject(data.foodNotes)) return false;
  const byDate = {};
  Object.values(data.foodNotes).forEach(n => { if (n && n.date) (byDate[n.date] = byDate[n.date] || []).push(n); });
  let changed = false;
  for (const notes of Object.values(byDate)) {
    if (notes.length < 2) continue;
    notes.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const keep = notes[0];
    const sum = (f) => notes.some(n => n[f] != null && n[f] !== '') ? notes.reduce((a, n) => a + (Number(n[f]) || 0), 0) : null;
    data.foodNotes[keep.id] = {
      ...keep,
      text: notes.map(n => String(n.text || '').trim()).filter(Boolean).join('\n'),
      calories: sum('calories'), protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat'),
    };
    notes.slice(1).forEach(n => { delete data.foodNotes[n.id]; });
    changed = true;
  }
  return changed;
}
