/**
 * foodBackfill.js
 * ------------------------------------------------------------------
 * When food tracking is set to "AI", older food notes that have no
 * kcal/macros yet get estimated in the background, one at a time:
 * on app start and right after AI is set up in Settings.
 *
 * - Uses foodAI.js: only lines without an estimate are sent, and notes
 *   with numbers someone typed are never touched.
 * - Gentle on the API: one request every few seconds (free Gemini
 *   keys allow about 10-15 a minute). A rate-limit or key error stops
 *   the run; it continues on the next app start.
 * - Notes that failed are remembered on this device for a day so a
 *   note the AI can't read isn't retried on every start.
 * ------------------------------------------------------------------
 */
import * as FoodRepo from './foodNoteRepository.js';
import * as AI from './macroAI.js';
import * as FoodAI from './foodAI.js';

const FAIL_KEY = 'compound_food_backfill_failed';
const GAP_MS = 5000;
let running = false;
let progress = { done: 0, total: 0, running: false };

const textKey = (n) => n.id + '|' + n.text.trim().length + '|' + n.text.trim().slice(0, 40);
function failed() { try { return JSON.parse(localStorage.getItem(FAIL_KEY) || '{}'); } catch (e) { return {}; } }
function markFailed(n) { const f = failed(); f[textKey(n)] = Date.now(); try { localStorage.setItem(FAIL_KEY, JSON.stringify(f)); } catch (e) { /* ignore */ } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** Notes that still need numbers (newest first). */
export function notesWithoutMacros() {
  const f = failed(), dayAgo = Date.now() - 86400000;
  return FoodRepo.listFoodNotes().filter(n => FoodAI.needsEstimate(n) && !(f[textKey(n)] > dayAgo));
}

export function backfillProgress() { return { ...progress }; }

/** Starts the background run if AI is on and something needs numbers. onUpdate(progress) is
 *  called after each note; onDone(addedCount, stopReason) at the end. Safe to call often. */
export async function runFoodBackfill({ onUpdate, onDone } = {}) {
  if (running) return;
  const s = AI.getAISettings();
  if (AI.getFoodMode(s) !== 'ai' || !AI.aiReady(s)) return;
  const todo = notesWithoutMacros();
  if (!todo.length) return;
  running = true;
  progress = { done: 0, total: todo.length, running: true };
  let added = 0, stop = '';
  for (const n of todo) {
    try {
      const r = await FoodAI.estimateNote(n.id);
      if (r) added++;
    } catch (e) {
      const m = e.message || '';
      if (/rate limit|quota|api key|rejected|reach the AI|Pick an AI|Set up/i.test(m)) { stop = m; break; }
      markFailed(n);
    }
    progress.done++;
    if (onUpdate) onUpdate({ ...progress });
    if (progress.done < todo.length) await sleep(GAP_MS);
  }
  running = false;
  progress.running = false;
  if (onDone) onDone(added, stop);
}
