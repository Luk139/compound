/**
 * foodAI.js
 * ------------------------------------------------------------------
 * Automatic AI macros for food notes (food tracking mode "AI").
 *
 * A day's note is a list of lines ("Skyr with oats", "Döner", ...).
 * Each line's estimate is cached on the note (note.aiLines, keyed by
 * the line's text), so adding lunch only asks the AI about lunch:
 * fast, and breakfast's numbers don't change every time. The note's
 * totals are the sum of its lines.
 *
 * Typing the numbers by hand sets note.macrosManual: from then on the
 * AI leaves that note alone. Old notes with hand-typed numbers (from
 * before this existed, or from the website) count as manual too.
 * ------------------------------------------------------------------
 */
import * as FoodRepo from './foodNoteRepository.js';
import * as AI from './macroAI.js';

export const linesOf = (text) => String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
const F = ['calories', 'protein', 'carbs', 'fat'];
const hasNumbers = (n) => F.some(k => n[k] != null);

export function aiOn(s = AI.getAISettings()) { return AI.getFoodMode(s) === 'ai' && AI.aiReady(s); }

/** True if the note has lines without an estimate and the AI may fill it. */
export function needsEstimate(n) {
  if (!n || n.macrosManual) return false;
  if (!n.aiLines && hasNumbers(n)) return false; // numbers typed before AI handled this note
  const c = n.aiLines || {};
  return linesOf(n.text).some(l => !c[l]);
}

/** Sum of a note's lines from its cache (lines still missing are left out). */
export function totalsOf(n) {
  const c = n.aiLines || {}, t = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  linesOf(n.text).forEach(l => { if (c[l]) F.forEach(k => { t[k] += c[l][k] || 0; }); });
  return t;
}

const inflight = new Map();
/** Estimates the note's new lines and updates its totals. Resolves to
 *  { added: {calories,...} of the new lines, total: {calories,...} } or null if nothing to do. */
export function estimateNote(id) {
  if (inflight.has(id)) return inflight.get(id);
  const p = (async () => {
    const n = FoodRepo.getFoodNote(id);
    if (!aiOn() || !needsEstimate(n)) return null;
    const cache = { ...(n.aiLines || {}) };
    const missing = [...new Set(linesOf(n.text).filter(l => !cache[l]))];
    const items = await AI.estimateItems(missing);
    const added = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    missing.forEach((l, i) => { cache[l] = items[i]; F.forEach(k => { added[k] += items[i][k] || 0; }); });
    const now = FoodRepo.getFoodNote(id); // the note may have changed while waiting
    if (!now || now.macrosManual) return null;
    const keep = {};
    linesOf(now.text).forEach(l => { if (cache[l]) keep[l] = cache[l]; });
    const next = { ...now, aiLines: keep };
    const total = totalsOf(next);
    FoodRepo.saveFoodNote({ ...next, ...total });
    return { added, total };
  })().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

/** "+520 kcal · 1240 kcal today · 960 left" */
export function resultLine(res, dateIsToday = true) {
  const s = AI.getAISettings();
  const goal = Number(s.kcalGoal) || 0;
  const t = res.total.calories;
  let msg = `+${res.added.calories} kcal · ${t} kcal ${dateIsToday ? 'today' : 'that day'}`;
  if (goal && dateIsToday) msg += t <= goal ? ` · ${goal - t} left` : ` · ${t - goal} over`;
  return msg;
}
