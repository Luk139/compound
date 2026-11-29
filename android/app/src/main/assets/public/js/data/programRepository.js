/**
 * programRepository.js
 * ------------------------------------------------------------------
 * CRUD for Program entities: a multi-week cycle that sequences
 * existing Plans, with a per-week note (e.g. "Deload: 60% volume")
 * and its progress. Progress is not tied to dates: see
 * programProgress.js.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData, todayStr } from './storage.js';
import * as PP from './programProgress.js';

/**
 * Date-free progress (see programProgress.js): weeks run top to bottom and a week only ends
 * when everything in it is logged or it's skipped by hand. These wrappers bind the pure
 * functions to the app's live data and persist whenever something changed.
 */
function withProgress(program) {
  if (PP.ensureProgress(getData(), program, todayStr())) persist();
  return program;
}

/** Per-week status + current week index for a program. */
export function getProgramState(program) {
  return PP.programState(getData(), withProgress(program), todayStr());
}

export { nextItem } from './programProgress.js';

/** Called after a NEW session/run is saved - credits it to the pinned program's current week if it fits there. */
export function recordLogged(logId) {
  if (PP.recordLogged(getData(), logId, todayStr())) persist();
}

export function skipWeek(programId, weekId) {
  const p = getProgram(programId); if (!p) return;
  withProgress(p); PP.skipWeek(p, weekId); persist();
}

export function unskipWeek(programId, weekId) {
  const p = getProgram(programId); if (!p) return;
  withProgress(p); PP.unskipWeek(p, weekId); persist();
}

export function restartProgram(programId) {
  const p = getProgram(programId); if (!p) return;
  PP.restartProgram(p); persist();
}

/** For a plan opened on its own: which program week it belongs to + that week's status, or null. */
export function programWeekForPlan(planId) {
  Object.values(getData().programs || {}).forEach(withProgress);
  return PP.programWeekForPlan(getData(), planId, todayStr());
}

/** The program week a logged session/run counted for (deload check for "last time"). */
export function weekForLog(logId) {
  return PP.weekForLog(getData(), logId);
}

export function listPrograms() {
  return Object.values(getData().programs || {}).sort((a, b) => a.name.localeCompare(b.name));
}

export function getProgram(id) {
  return (getData().programs || {})[id];
}

export function createProgram(name, goal) {
  const data = getData();
  const id = uid();
  if (!data.programs) data.programs = {};
  data.programs[id] = { id, name, goal: goal || '', weeks: [], startDate: null, progress: { done: {}, skipped: [] } };
  persist();
  return data.programs[id];
}

export function updateProgram(id, patch) {
  const data = getData();
  if (data.programs && data.programs[id]) { Object.assign(data.programs[id], patch); persist(); }
}

export function deleteProgram(id) {
  const data = getData();
  if (data.programs) { delete data.programs[id]; persist(); }
}

export function addWeekToProgram(programId, week) {
  const data = getData();
  const p = data.programs && data.programs[programId];
  if (!p) return null;
  const w = { id: uid(), label: week.label || `Week ${p.weeks.length + 1}`, planId: week.planId || null, note: week.note || '' };
  p.weeks.push(w);
  persist();
  return w;
}

export function updateWeek(programId, weekId, patch) {
  const data = getData();
  const p = data.programs && data.programs[programId];
  if (!p) return;
  const w = p.weeks.find(x => x.id === weekId);
  if (w) { Object.assign(w, patch); persist(); }
}

export function removeWeek(programId, weekId) {
  const data = getData();
  const p = data.programs && data.programs[programId];
  if (!p) return;
  p.weeks = p.weeks.filter(w => w.id !== weekId);
  persist();
}

export function moveWeek(programId, weekId, direction) {
  const data = getData();
  const p = data.programs && data.programs[programId];
  if (!p) return;
  const idx = p.weeks.findIndex(w => w.id === weekId);
  const newIdx = idx + direction;
  if (idx === -1 || newIdx < 0 || newIdx >= p.weeks.length) return;
  [p.weeks[idx], p.weeks[newIdx]] = [p.weeks[newIdx], p.weeks[idx]];
  persist();
}
