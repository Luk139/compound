/**
 * pinRepository.js
 * ------------------------------------------------------------------
 * Which program or plan the user is currently following - the thing
 * "Today's Workout" reads from to figure out what to suggest. Pinning
 * a program takes priority over a pinned plan (a program already
 * implies a specific plan via its current week); pinning a plan
 * directly is for when there's no program, just a repeating rotation
 * like Push/Pull/Legs. This is real synced data (unlike a device-only
 * display preference), so it lives in the main data store.
 * ------------------------------------------------------------------
 */

import { getData, persist } from './storage.js';

export function getPinnedProgramId() {
  return getData().pinnedProgramId || null;
}

export function getPinnedPlanId() {
  return getData().pinnedPlanId || null;
}

/** Pinning a program clears any pinned plan - only one "current thing" makes sense at a time. */
export function pinProgram(programId) {
  const data = getData();
  data.pinnedProgramId = programId;
  data.pinnedPlanId = null;
  persist();
}

/** Pinning a plan clears any pinned program, for the same reason. */
export function pinPlan(planId) {
  const data = getData();
  data.pinnedPlanId = planId;
  data.pinnedProgramId = null;
  persist();
}

export function clearPin() {
  const data = getData();
  data.pinnedProgramId = null;
  data.pinnedPlanId = null;
  persist();
}
