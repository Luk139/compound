/**
 * challengeRepository.js
 * ------------------------------------------------------------------
 * Starting a built-in challenge (see challenges.js). A challenge is
 * just a share package, so this goes through the same non-destructive
 * mergeImportPackage() as any shared workout/plan/program: it only
 * ever adds, and habits/exercises/runs you already have (same name)
 * are reused instead of duplicated.
 *
 * On top of the import it starts a program at week 1 and optionally makes the challenge's plan or
 * program the current one for Today.
 * ------------------------------------------------------------------
 */

import * as BackupRepo from './backupRepository.js';
import * as PinRepo from './pinRepository.js';
import { getData, persist, todayStr } from './storage.js';

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function pinTargetName(ch) {
  if (!ch.pin) return null;
  const src = ch.pin.type === 'program' ? ch.package.programs : ch.package.plans;
  return src && src[ch.pin.id] ? src[ch.pin.id].name : null;
}

/** True if this challenge looks already started (its plan/program, or all its habits, exist). */
export function isChallengeStarted(ch) {
  const data = getData();
  const target = pinTargetName(ch);
  if (target) {
    const pool = ch.pin.type === 'program' ? data.programs : data.plans;
    return Object.values(pool || {}).some(x => sameName(x.name, target));
  }
  const habits = Object.values(ch.package.habits || {});
  return habits.length > 0 && habits.every(h => Object.values(data.habits || {}).some(x => sameName(x.name, h.name)));
}

/** Name of whatever is currently pinned (program or plan), or null. */
export function currentPinName() {
  const data = getData();
  if (data.pinnedProgramId && data.programs[data.pinnedProgramId]) return data.programs[data.pinnedProgramId].name;
  if (data.pinnedPlanId && data.plans[data.pinnedPlanId]) return data.plans[data.pinnedPlanId].name;
  return null;
}

export function startChallenge(ch, makeCurrent) {
  // deep copy so the built-in definition can never be mutated by the import
  const res = BackupRepo.mergeImportPackage(JSON.parse(JSON.stringify(ch.package)));
  const data = getData();
  if (ch.pin && ch.pin.type === 'program') {
    const pid = res.programIds && res.programIds[ch.pin.id];
    if (pid && data.programs[pid]) {
      data.programs[pid].progress = { done: {}, skipped: [] }; // starts at week 1, item 1
      persist();
      if (makeCurrent) PinRepo.pinProgram(pid);
    }
  } else if (ch.pin && ch.pin.type === 'plan' && makeCurrent) {
    const pid = res.planIds && res.planIds[ch.pin.id];
    if (pid) PinRepo.pinPlan(pid);
  }
  return res;
}
