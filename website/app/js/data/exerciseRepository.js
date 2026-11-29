/**
 * exerciseRepository.js
 * ------------------------------------------------------------------
 * CRUD and queries for Exercise entities (see models/types.js).
 * An exercise is just a name - the interesting data (targets, PRs,
 * history) lives on Workout/Session and gets computed here by
 * scanning sessions, not stored on the exercise itself.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData } from './storage.js';

export function listExercises() {
  return Object.values(getData().exercises).sort((a, b) => a.name.localeCompare(b.name));
}

export function getExercise(id) {
  return getData().exercises[id];
}

export function createExercise(name) {
  const data = getData();
  const id = uid();
  data.exercises[id] = { id, name };
  persist();
  return data.exercises[id];
}

export function renameExercise(id, name) {
  const data = getData();
  if (data.exercises[id]) { data.exercises[id].name = name; persist(); }
}

export function deleteExercise(id) {
  const data = getData();
  delete data.exercises[id];
  Object.values(data.workouts).forEach(w => { w.exerciseIds = w.exerciseIds.filter(x => x !== id); });
  persist();
}

export function exerciseUsageCount(id) {
  return Object.values(getData().workouts).filter(w => w.exerciseIds.includes(id)).length;
}

/** Every logged session that touched this exercise, oldest first. */
export function exerciseHistory(id) {
  return Object.values(getData().sessions)
    .map(s => ({ session: s, entry: s.entries.find(e => e.exerciseId === id) }))
    .filter(x => x.entry)
    .map(x => ({ sessionId: x.session.id, date: x.session.date, sets: x.entry.sets }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Best set ever logged for this exercise (heaviest weight, ties broken by more reps). */
export function exercisePR(id) {
  const history = exerciseHistory(id);
  let best = null;
  history.forEach(h => {
    h.sets.forEach(set => {
      const weight = parseFloat(set.weight) || 0;
      const reps = parseFloat(set.reps) || 0;
      if (!best || weight > best.weight || (weight === best.weight && reps > best.reps)) {
        best = { weight, reps, date: h.date };
      }
    });
  });
  return best;
}
