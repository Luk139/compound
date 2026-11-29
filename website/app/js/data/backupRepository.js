/**
 * backupRepository.js
 * ------------------------------------------------------------------
 * Everything related to getting data OUT of and INTO the app as a
 * whole, rather than one entity at a time:
 *   - all() / restore(): full backup export/import (destructive -
 *     restore() replaces everything).
 *   - buildWorkoutSharePackage() / buildPlanSharePackage(): package
 *     a single workout or plan (+ its dependencies) to send to
 *     someone else.
 *   - mergeImportPackage(): the non-destructive counterpart -
 *     adds a shared package into the existing library without
 *     touching anything already there.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData, replaceData, seedData, todayStr, migrateIntervalHistory } from './storage.js';
import { sanitizeColor } from '../models/colors.js';
import { normalizeFoodNotes } from './syncMerge.js';

export function all() {
  return getData();
}

export function reset() {
  replaceData(seedData());
  persist();
}

/** Full backup restore - replaces everything currently in the app. Destructive by design. */
export function restore(newData, { keepDraft = false } = {}) {
  const data = {
    exercises: (newData && newData.exercises) || {},
    workouts: (newData && newData.workouts) || {},
    plans: (newData && newData.plans) || {},
    sessions: (newData && newData.sessions) || {},
    runs: (newData && newData.runs) || {},
    runTemplates: (newData && newData.runTemplates) || {},
    programs: (newData && newData.programs) || {},
    habits: (newData && newData.habits) || {},
    habitLogs: (newData && newData.habitLogs) || {},
    foodNotes: (newData && newData.foodNotes) || {},
    weightEntries: (newData && newData.weightEntries) || {},
    // These four were missing entirely from this reconstruction until now - since restore() is
    // called on every sync pull (the realtime listener and the on-resume catch-up both call it,
    // not just a manual restore), that meant a pinned program/plan silently got wiped on every
    // single sync, and journal entries/notes were equally at risk despite journal being an
    // otherwise fully separate feature - both bugs traced to this one incomplete field list.
    journalEntries: (newData && newData.journalEntries) || {},
    journalNotes: (newData && newData.journalNotes) || {},
    journalTrash: (newData && newData.journalTrash) || {}, // Recently Deleted journal entries, kept 30 days
    pinnedProgramId: (newData && newData.pinnedProgramId) || null,
    pinnedPlanId: (newData && newData.pinnedPlanId) || null,
    // never resume someone else's in-progress workout after a restore; a sync merge passes
    // keepDraft so this phone's own running workout survives a change made on another device
    draft: keepDraft ? ((newData && newData.draft) || null) : null,
  };
  replaceData(data);
  // apply the same migrations storage.js's load() does, in case this is an older-format backup
  Object.values(data.workouts).forEach(w => {
    if (!w.targets) w.targets = {};
    w.color = sanitizeColor(w.color); // guards against an invalid color (e.g. from a hand-edited or externally-generated file) rendering as an invisible chip
  });
  Object.values(data.runTemplates).forEach(r => { r.color = sanitizeColor(r.color); });
  Object.values(data.programs).forEach(p => { if (p.startDate === undefined) p.startDate = null; });
  Object.values(data.habits).forEach(h => { if (h.intervalDays === undefined) h.intervalDays = null; });
  migrateIntervalHistory(data);
  normalizeFoodNotes(data); // one food note per day (combines older per-meal website entries)
  Object.values(data.plans).forEach(p => {
    if (!p.runTemplateIds) p.runTemplateIds = [];
    if (p.goal === undefined) p.goal = '';
    if (!p.itemOrder) {
      p.itemOrder = [
        ...(p.workoutIds || []).map(id => ({ type: 'workout', id })),
        ...(p.runTemplateIds || []).map(id => ({ type: 'run', id })),
      ];
    }
  });
  persist();
}

// ---- sharing: package a single workout or plan (+ dependencies) to send to someone else ----

export function buildWorkoutSharePackage(workoutId) {
  const data = getData();
  const w = data.workouts[workoutId];
  if (!w) return null;
  const exercises = {};
  w.exerciseIds.forEach(eid => { if (data.exercises[eid]) exercises[eid] = data.exercises[eid]; });
  return { shareType: 'workout', exercises, workouts: { [w.id]: w } };
}

export function buildPlanSharePackage(planId) {
  const data = getData();
  const p = data.plans[planId];
  if (!p) return null;
  const workouts = {};
  const runTemplates = {};
  const exercises = {};
  p.workoutIds.forEach(wid => {
    const w = data.workouts[wid];
    if (!w) return;
    workouts[wid] = w;
    w.exerciseIds.forEach(eid => { if (data.exercises[eid]) exercises[eid] = data.exercises[eid]; });
  });
  (p.runTemplateIds || []).forEach(rid => { if (data.runTemplates[rid]) runTemplates[rid] = data.runTemplates[rid]; });
  return { shareType: 'plan', exercises, workouts, runTemplates, plans: { [p.id]: p } };
}

/**
 * Non-destructive import: adds a shared workout/plan into the existing library.
 * Exercises are deduped by name (case-insensitive) against what's already here; everything
 * else (workouts, run templates, plans) is always added as new so nothing existing is overwritten.
 */
export function mergeImportPackage(pkg) {
  const data = getData();
  const exerciseIdMap = {}; // package exercise id -> local exercise id (existing or newly created)
  Object.values(pkg.exercises || {}).forEach(e => {
    const existing = Object.values(data.exercises).find(x => x.name.trim().toLowerCase() === e.name.trim().toLowerCase());
    if (existing) {
      exerciseIdMap[e.id] = existing.id;
    } else {
      const id = uid();
      data.exercises[id] = { id, name: e.name };
      exerciseIdMap[e.id] = id;
    }
  });

  const workoutIdMap = {}; // package workout id -> newly created local workout id
  Object.values(pkg.workouts || {}).forEach(w => {
    const id = uid();
    const newExerciseIds = w.exerciseIds.map(eid => exerciseIdMap[eid]).filter(Boolean);
    const newTargets = {};
    Object.entries(w.targets || {}).forEach(([eid, t]) => {
      const mapped = exerciseIdMap[eid];
      if (mapped) newTargets[mapped] = t;
    });
    data.workouts[id] = { id, name: w.name, color: sanitizeColor(w.color), exerciseIds: newExerciseIds, targets: newTargets };
    workoutIdMap[w.id] = id;
  });

  const runTemplateIdMap = {}; // package run template id -> local id (existing or newly created)
  Object.values(pkg.runTemplates || {}).forEach(r => {
    const existing = Object.values(data.runTemplates).find(x => x.name.trim().toLowerCase() === r.name.trim().toLowerCase());
    if (existing) {
      runTemplateIdMap[r.id] = existing.id;
    } else {
      const id = uid();
      data.runTemplates[id] = { id, name: r.name, color: sanitizeColor(r.color), goal: r.goal || '' };
      runTemplateIdMap[r.id] = id;
    }
  });

  let plansAdded = 0;
  const planIdMap = {}; // package plan id -> newly created local plan id, needed so a program's weeks (below) can point at the right new plan
  Object.values(pkg.plans || {}).forEach(p => {
    const id = uid();
    const newWorkoutIds = p.workoutIds.map(wid => workoutIdMap[wid]).filter(Boolean);
    const newRunTemplateIds = (p.runTemplateIds || []).map(rid => runTemplateIdMap[rid]).filter(Boolean);
    const newItemOrder = (p.itemOrder || []).map(it => {
      const mapped = it.type === 'workout' ? workoutIdMap[it.id] : runTemplateIdMap[it.id];
      return mapped ? { type: it.type, id: mapped } : null;
    }).filter(Boolean);
    data.plans[id] = { id, name: p.name, goal: p.goal || '', workoutIds: newWorkoutIds, runTemplateIds: newRunTemplateIds, itemOrder: newItemOrder };
    if (p.daily) data.plans[id].daily = true; // due every day, not once per week (see todaysWorkout.js)
    planIdMap[p.id] = id;
    plansAdded++;
  });

  // A program is always added fresh too (never deduped/merged into an existing one), same as
  // plans - each week just needs its planId remapped through planIdMap above. Progress always
  // starts fresh at week 1 (never the sender's progress).
  let programsAdded = 0;
  const programIdMap = {}; // package program id -> new local id, so a caller (starting a challenge) can find the program it just added
  if (!data.programs) data.programs = {};
  Object.values(pkg.programs || {}).forEach(prog => {
    const id = uid();
    const newWeeks = (prog.weeks || []).map(w => ({
      id: uid(),
      label: w.label,
      note: w.note || '',
      planId: w.planId ? (planIdMap[w.planId] || null) : null,
    }));
    data.programs[id] = { id, name: prog.name, goal: prog.goal || '', weeks: newWeeks, startDate: null, progress: { done: {}, skipped: [] } };
    programIdMap[prog.id] = id;
    programsAdded++;
  });

  // Habits (challenges bring these): deduped by name like exercises, so starting a challenge
  // twice, or one whose habit you already track, never creates a second copy.
  let habitsAdded = 0;
  if (!data.habits) data.habits = {};
  Object.values(pkg.habits || {}).forEach(h => {
    const exists = Object.values(data.habits).some(x => x.name.trim().toLowerCase() === h.name.trim().toLowerCase());
    if (exists) return;
    const id = uid();
    data.habits[id] = { id, name: h.name, intervalDays: h.intervalDays && h.intervalDays > 1 ? h.intervalDays : null, createdAt: todayStr() };
    if (h.autoTrack) data.habits[id].autoTrack = h.autoTrack;
    habitsAdded++;
  });

  persist();
  return {
    exercisesAdded: Object.keys(exerciseIdMap).length,
    workoutsAdded: Object.keys(workoutIdMap).length,
    runTemplatesAdded: Object.keys(runTemplateIdMap).length,
    plansAdded,
    programsAdded,
    habitsAdded,
    planIds: planIdMap,
    programIds: programIdMap,
  };
}
