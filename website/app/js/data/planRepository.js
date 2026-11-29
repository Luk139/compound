/**
 * planRepository.js
 * ------------------------------------------------------------------
 * CRUD for Plan entities: a named, goal-having, ordered mix of
 * Workouts and RunTemplates (itemOrder holds the combined order so
 * they can be interleaved - Push, Pull, Run, Legs, Push, Run...).
 * ------------------------------------------------------------------
 */

import { uid, persist, getData } from './storage.js';

export function listPlans() {
  return Object.values(getData().plans).sort((a, b) => a.name.localeCompare(b.name));
}

export function getPlan(id) {
  return getData().plans[id];
}

export function createPlan(name, workoutIds, runTemplateIds, goal) {
  const data = getData();
  const id = uid();
  const wIds = workoutIds || [];
  const rIds = runTemplateIds || [];
  data.plans[id] = {
    id, name,
    goal: goal || '',
    workoutIds: wIds,
    runTemplateIds: rIds,
    itemOrder: [...wIds.map(wid => ({ type: 'workout', id: wid })), ...rIds.map(rid => ({ type: 'run', id: rid }))],
  };
  persist();
  return data.plans[id];
}

export function updatePlan(id, patch) {
  const data = getData();
  if (data.plans[id]) { Object.assign(data.plans[id], patch); persist(); }
}

export function deletePlan(id) {
  const data = getData();
  delete data.plans[id];
  persist();
}

export function addWorkoutToPlan(planId, workoutId) {
  const p = getData().plans[planId];
  if (p && !p.workoutIds.includes(workoutId)) {
    p.workoutIds.push(workoutId);
    if (!p.itemOrder) p.itemOrder = [];
    p.itemOrder.push({ type: 'workout', id: workoutId });
    persist();
  }
}

export function removeWorkoutFromPlan(planId, workoutId) {
  const p = getData().plans[planId];
  if (p) {
    p.workoutIds = p.workoutIds.filter(x => x !== workoutId);
    p.itemOrder = (p.itemOrder || []).filter(it => !(it.type === 'workout' && it.id === workoutId));
    persist();
  }
}

export function addRunTemplateToPlan(planId, runTemplateId) {
  const p = getData().plans[planId];
  if (p && !(p.runTemplateIds || []).includes(runTemplateId)) {
    if (!p.runTemplateIds) p.runTemplateIds = [];
    p.runTemplateIds.push(runTemplateId);
    if (!p.itemOrder) p.itemOrder = [];
    p.itemOrder.push({ type: 'run', id: runTemplateId });
    persist();
  }
}

export function removeRunTemplateFromPlan(planId, runTemplateId) {
  const p = getData().plans[planId];
  if (p) {
    p.runTemplateIds = (p.runTemplateIds || []).filter(x => x !== runTemplateId);
    p.itemOrder = (p.itemOrder || []).filter(it => !(it.type === 'run' && it.id === runTemplateId));
    persist();
  }
}

/** Single combined order across workouts AND runs, so they can be interleaved (Push, Pull, Run, Legs, Push, Run...). */
export function moveItemInPlan(planId, type, itemId, direction) {
  const p = getData().plans[planId];
  if (!p || !p.itemOrder) return;
  const idx = p.itemOrder.findIndex(it => it.type === type && it.id === itemId);
  const newIdx = idx + direction;
  if (idx === -1 || newIdx < 0 || newIdx >= p.itemOrder.length) return;
  [p.itemOrder[idx], p.itemOrder[newIdx]] = [p.itemOrder[newIdx], p.itemOrder[idx]];
  persist();
}

export function isPlanPartOfAnyProgram(planId) {
  return Object.values(getData().programs || {}).some(p => p.weeks.some(w => w.planId === planId));
}
