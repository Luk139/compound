/**
 * storage.js
 * ------------------------------------------------------------------
 * The lowest layer of the app: talks to localStorage directly and
 * owns the single in-memory `data` object every repository reads
 * and mutates. Nothing outside data/ should touch localStorage or
 * the shape of the saved JSON directly - that's what this file is
 * for. Repositories (exerciseRepository.js, workoutRepository.js,
 * etc.) import `getData()` and `persist()` from here.
 *
 * This file is also where schema migrations live: whenever a field
 * gets added to a saved entity (see models/types.js), the `load()`
 * function below is where old saves get backfilled with a sensible
 * default so they keep working after an app update.
 * ------------------------------------------------------------------
 */

import { sanitizeColor } from '../models/colors.js';
import { normalizeFoodNotes } from './syncMerge.js';

const STORAGE_KEY = 'ironlog_data_v1';

/** Generates a random id for a new entity. */
export function uid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);
}

/** Today's date as YYYY-MM-DD, in the device's local timezone. */
export function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

export function daysBetween(dateStrA, dateStrB) {
  const a = new Date(dateStrA + 'T00:00:00');
  const b = new Date(dateStrB + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}

/** The starter data a brand-new install gets: three basic workouts and a Push/Pull/Legs plan. */
function seedData() {
  const exercises = {};
  const mk = (name) => { const id = uid(); exercises[id] = { id, name }; return id; };

  const push = [mk('Bench Press'), mk('Overhead Press'), mk('Incline Dumbbell Press'), mk('Tricep Pushdown'), mk('Lateral Raise')];
  const pull = [mk('Deadlift'), mk('Barbell Row'), mk('Lat Pulldown'), mk('Face Pull'), mk('Bicep Curl')];
  const legs = [mk('Back Squat'), mk('Leg Press'), mk('Romanian Deadlift'), mk('Leg Curl'), mk('Calf Raise')];

  const wPush = uid(), wPull = uid(), wLegs = uid();
  const workouts = {
    [wPush]: { id: wPush, name: 'Push Day', color: 'rust', exerciseIds: push, targets: {} },
    [wPull]: { id: wPull, name: 'Pull Day', color: 'blue', exerciseIds: pull, targets: {} },
    [wLegs]: { id: wLegs, name: 'Leg Day', color: 'gold', exerciseIds: legs, targets: {} },
  };

  const planId = uid();
  const plans = {
    [planId]: {
      id: planId, name: 'Push Pull Legs', goal: '',
      workoutIds: [wPush, wPull, wLegs], runTemplateIds: [],
      itemOrder: [{ type: 'workout', id: wPush }, { type: 'workout', id: wPull }, { type: 'workout', id: wLegs }],
    },
  };

  return { exercises, workouts, plans, sessions: {}, runs: {}, runTemplates: {}, programs: {}, habits: {}, habitLogs: {}, foodNotes: {}, weightEntries: {}, journalEntries: {}, journalNotes: {}, journalTrash: {}, draft: null, pinnedProgramId: null, pinnedPlanId: null };
}

/**
 * Loads saved data from localStorage, or seeds a fresh install.
 * Also upgrades older saves in place: every schema change the app has
 * ever made gets a corresponding backfill line here, so a save from
 * months ago loads cleanly on the current version without needing
 * anything hand-edited.
 */
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!parsed.runs) parsed.runs = {}; // migrate older saves that predate run tracking
      if (!parsed.runTemplates) parsed.runTemplates = {}; // migrate older saves that predate run plan-items
      if (!parsed.programs) parsed.programs = {}; // migrate older saves that predate programs
      if (!parsed.habits) parsed.habits = {}; // migrate older saves that predate habit tracking
      Object.values(parsed.habits).forEach(h => { if (h.intervalDays === undefined) h.intervalDays = null; }); // migrate older saves that predate interval habits
      migrateIntervalHistory(parsed); // backfill interval history for habits changed before it existed
      if (!parsed.habitLogs) parsed.habitLogs = {};
      if (!parsed.foodNotes) parsed.foodNotes = {}; // migrate older saves that predate the food/calorie tracker
      if (!parsed.weightEntries) parsed.weightEntries = {}; // migrate older saves that predate weight tracking
      Object.values(parsed.workouts || {}).forEach(w => {
        if (!w.targets) w.targets = {};
        w.color = sanitizeColor(w.color); // guards against an invalid color rendering as an invisible chip
      }); // migrate older saves that predate set/rep targets
      Object.values(parsed.runTemplates || {}).forEach(r => { r.color = sanitizeColor(r.color); });
      if (parsed.draft === undefined) parsed.draft = null; // migrate older saves that predate the in-progress draft
      Object.values(parsed.programs || {}).forEach(p => { if (p.startDate === undefined) p.startDate = null; }); // migrate older saves that predate program start dates
      Object.values(parsed.plans || {}).forEach(p => {
        if (!p.runTemplateIds) p.runTemplateIds = [];
        if (p.goal === undefined) p.goal = ''; // migrate older saves that predate plan goals
        if (!p.itemOrder) {
          // migrate older saves: build the combined order from the two separate lists
          p.itemOrder = [
            ...p.workoutIds.map(id => ({ type: 'workout', id })),
            ...p.runTemplateIds.map(id => ({ type: 'run', id })),
          ];
        }
      });
      if (parsed.pinnedProgramId === undefined) parsed.pinnedProgramId = null; // migrate older saves that predate the Today's Workout pin
      if (parsed.pinnedPlanId === undefined) parsed.pinnedPlanId = null;
      // Older saves predate storing when a habit was created, which the consistency score needs
      // to avoid judging a habit against a window longer than it has actually existed (a habit
      // logged perfectly every day since it was made still read well under 100% otherwise,
      // since the score divided by a fixed 60-day window regardless of the habit's real age).
      // The earliest logged date is the best available stand-in for habits that predate this.
      Object.values(parsed.habits || {}).forEach(h => {
        if (h.createdAt) return;
        const logDates = Object.values(parsed.habitLogs || {}).filter(l => l.habitId === h.id).map(l => l.date).sort();
        h.createdAt = logDates.length ? logDates[0] : todayStr();
      });
      if (!parsed.journalEntries) parsed.journalEntries = {}; // migrate older saves that predate the journal feature
      if (!parsed.journalNotes) parsed.journalNotes = {};
      if (!parsed.journalTrash) parsed.journalTrash = {}; // Recently Deleted (Nov 2026)
      normalizeFoodNotes(parsed); // one food note per day: combines older per-meal website entries (Nov 2026)
      return parsed;
    }
  } catch (e) { console.error('load failed', e); }
  const seeded = seedData();
  saveToDisk(seeded);
  return seeded;
}

function saveToDisk(dataObj) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(dataObj));
}

/** The single in-memory copy of everything. Repositories mutate this directly, then call persist(). */
let data = load();

/** Writes the current in-memory data to localStorage. Call after any mutation. */
export function persist() {
  saveToDisk(data);
  // Dynamic import (not a top-level one) to avoid a circular dependency - syncRepository imports
  // backupRepository which imports this file. Only actually touches the network if auto-sync has
  // been turned on (signed-in users only); a no-op import otherwise.
  import('./syncRepository.js').then(m => m.scheduleAutoPush()).catch(() => {});
}

/** Returns the live data object. Repositories read/write its properties directly. */
export function getData() {
  return data;
}

/** Replaces the in-memory data wholesale - used by reset() and restore() in backupRepository.js. */
export function replaceData(newData) {
  data = newData;
}

/** Re-exposed so backupRepository.js can seed a fresh reset without duplicating the starter data. */
export { seedData };

/** One-off backfill: D3K2 went from every 5 to every 3 days on 2026-10-12, before interval
 *  history existed (see habitRepository.js), so its history is reconstructed here. Idempotent. */
export function migrateIntervalHistory(data) {
  const d3 = data && data.habits && data.habits['7118bd41-2ce1-4c2e-97b5-b29648cf7830'];
  if (d3 && !d3.intervalHistory && d3.intervalDays === 3) {
    d3.intervalHistory = [{ from: d3.createdAt || '2026-08-11', days: 5 }, { from: '2026-10-12', days: 3 }];
  }
  // One-off: Exercise counts as fully consistent at 5 days per week (rest days are planned)
  const ex = data && data.habits && data.habits['1cd82f1c-d6f9-490c-89b7-9c17bd050945'];
  if (ex && ex.weeklyTarget === undefined) ex.weeklyTarget = 5;
}
