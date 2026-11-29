/**
 * workoutRepository.js
 * ------------------------------------------------------------------
 * CRUD for Workout entities: a named, colored, ordered list of
 * exercises, each with an optional set/rep target. Also owns the
 * "has this workout been logged" completion checks used by
 * program-linked plans (see programRepository.js / planRepository.js
 * for how those get scoped to a specific week).
 * ------------------------------------------------------------------
 */

import { uid, persist, getData } from './storage.js';
import { isPlanPartOfAnyProgram } from './planRepository.js';

/** True if every plan containing this workout is itself a program week's plan - i.e. this
 *  workout only ever shows up as a phase of some program (like "Push A" in an 8-week block),
 *  never logged casually on its own. A workout in no plan at all, or in even one plan that
 *  isn't program-linked, is NOT program-only - it's a real standalone workout. */
export function isWorkoutOnlyInPrograms(workoutId) {
  const plans = Object.values(getData().plans || {}).filter(p => (p.itemOrder || []).some(it => it.type === 'workout' && it.id === workoutId));
  if (!plans.length) return false;
  return plans.every(p => isPlanPartOfAnyProgram(p.id));
}

export function listWorkouts() {
  return Object.values(getData().workouts).sort((a, b) => a.name.localeCompare(b.name));
}

export function getWorkout(id) {
  return getData().workouts[id];
}

export function createWorkout(name, color, exerciseIds, targets) {
  const data = getData();
  const id = uid();
  data.workouts[id] = { id, name, color: color || 'rust', exerciseIds: exerciseIds || [], targets: targets || {} };
  persist();
  return data.workouts[id];
}

export function updateWorkout(id, patch) {
  const data = getData();
  if (data.workouts[id]) { Object.assign(data.workouts[id], patch); persist(); }
}

export function deleteWorkout(id) {
  const data = getData();
  delete data.workouts[id];
  Object.values(data.plans).forEach(p => {
    p.workoutIds = p.workoutIds.filter(x => x !== id);
    if (p.itemOrder) p.itemOrder = p.itemOrder.filter(it => !(it.type === 'workout' && it.id === id));
  });
  persist();
}

export function workoutPlanCount(id) {
  return Object.values(getData().plans).filter(p => p.workoutIds.includes(id)).length;
}

export function addExerciseToWorkout(workoutId, exerciseId) {
  const w = getData().workouts[workoutId];
  if (w && !w.exerciseIds.includes(exerciseId)) { w.exerciseIds.push(exerciseId); persist(); }
}

export function removeExerciseFromWorkout(workoutId, exerciseId) {
  const w = getData().workouts[workoutId];
  if (w) {
    w.exerciseIds = w.exerciseIds.filter(x => x !== exerciseId);
    if (w.targets) delete w.targets[exerciseId];
    persist();
  }
}

/** Target sets / rep range for one exercise within one workout - the pre-filled boxes when tracking come from this. */
export function setExerciseTarget(workoutId, exerciseId, target) {
  const w = getData().workouts[workoutId];
  if (!w) return;
  if (!w.targets) w.targets = {};
  if (!target || (!target.sets && !target.repsMin && !target.repsMax)) {
    delete w.targets[exerciseId];
  } else {
    w.targets[exerciseId] = target;
  }
  persist();
}

export function moveExerciseInWorkout(workoutId, exerciseId, direction) {
  const w = getData().workouts[workoutId];
  if (!w) return;
  const idx = w.exerciseIds.indexOf(exerciseId);
  const newIdx = idx + direction;
  if (idx === -1 || newIdx < 0 || newIdx >= w.exerciseIds.length) return;
  [w.exerciseIds[idx], w.exerciseIds[newIdx]] = [w.exerciseIds[newIdx], w.exerciseIds[idx]];
  persist();
}

/**
 * Has this exact workout ever been logged? Used as a fallback for "done" badges when a
 * program has no start date set (so there's no way to know date ranges per week) -
 * otherwise hasWorkoutBeenLoggedInRange() is what's actually used, since a workout reused
 * across multiple weeks (e.g. the same "Push A (Build)" in weeks 3, 5, and 6) would
 * otherwise show as done in every week the moment it's done in any one of them.
 */
export function hasWorkoutBeenLogged(workoutId) {
  return Object.values(getData().sessions).some(s => s.workoutId === workoutId);
}

export function hasWorkoutBeenLoggedInRange(workoutId, startDate, endDate) {
  return Object.values(getData().sessions).some(s => s.workoutId === workoutId && s.date >= startDate && s.date <= endDate);
}

/** Simple, transparent deload heuristic: last 3 RPE-logged sessions for this workout averaging 8+. */
export function workoutDeloadSuggestion(workoutId) {
  const sessions = Object.values(getData().sessions)
    .filter(s => s.workoutId === workoutId && s.rpe != null)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (sessions.length < 3) return null;
  const recent = sessions.slice(-3);
  const avg = recent.reduce((sum, s) => sum + s.rpe, 0) / recent.length;
  if (avg >= 8) return { avgRpe: Math.round(avg * 10) / 10, sessionCount: recent.length };
  return null;
}
