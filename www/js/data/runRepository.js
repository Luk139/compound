/**
 * runRepository.js
 * ------------------------------------------------------------------
 * Two related entities live here:
 *   - Run: an actual logged run (date, distance, pace, structure,
 *     notes) - usually filled in by hand from Strava/Polar after
 *     the fact, not tracked live like a lifting session.
 *   - RunTemplate: a reusable "Run" as a plan item (name + goal,
 *     e.g. "Zone 2 Easy Run") - starting one just pre-fills the Log
 *     Run form via its runTemplateId, which is what lets a
 *     program-linked plan check whether that run's been done.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData } from './storage.js';
import * as ProgramRepo from './programRepository.js';

// ---- logged runs ----

export function listRuns() {
  return Object.values(getData().runs).sort((a, b) => b.date.localeCompare(a.date));
}

export function getRun(id) {
  return getData().runs[id];
}

export function runsByDate(dateStr) {
  return Object.values(getData().runs).filter(r => r.date === dateStr);
}

export function saveRun(run) {
  const data = getData();
  const isNew = !run.id || !data.runs[run.id];
  const id = run.id || uid();
  data.runs[id] = { ...run, id };
  persist();
  if (isNew) ProgramRepo.recordLogged(id); // counts toward the current program week if it belongs there
  return data.runs[id];
}

export function deleteRun(id) {
  const data = getData();
  delete data.runs[id];
  persist();
}

export function hasRunTemplateBeenLogged(runTemplateId) {
  return Object.values(getData().runs).some(r => r.runTemplateId === runTemplateId);
}

export function hasRunTemplateBeenLoggedInRange(runTemplateId, startDate, endDate) {
  return Object.values(getData().runs).some(r => r.runTemplateId === runTemplateId && r.date >= startDate && r.date <= endDate);
}

// ---- run templates (a "Run" as a plan item - name + goal, no exercises) ----

export function listRunTemplates() {
  return Object.values(getData().runTemplates).sort((a, b) => a.name.localeCompare(b.name));
}

export function getRunTemplate(id) {
  return getData().runTemplates[id];
}

export function createRunTemplate(name, goal, color) {
  const data = getData();
  const id = uid();
  data.runTemplates[id] = { id, name, goal: goal || '', color: color || 'rust' };
  persist();
  return data.runTemplates[id];
}

export function updateRunTemplate(id, patch) {
  const data = getData();
  if (data.runTemplates[id]) { Object.assign(data.runTemplates[id], patch); persist(); }
}

export function deleteRunTemplate(id) {
  const data = getData();
  delete data.runTemplates[id];
  Object.values(data.plans).forEach(p => {
    p.runTemplateIds = (p.runTemplateIds || []).filter(x => x !== id);
    if (p.itemOrder) p.itemOrder = p.itemOrder.filter(it => !(it.type === 'run' && it.id === id));
  });
  persist();
}

export function runTemplatePlanCount(id) {
  return Object.values(getData().plans).filter(p => (p.runTemplateIds || []).includes(id)).length;
}
