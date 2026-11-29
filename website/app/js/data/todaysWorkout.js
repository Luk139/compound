/**
 * todaysWorkout.js
 * ------------------------------------------------------------------
 * Figures out what "Today's Workout" should suggest, based on
 * whatever is pinned (see pinRepository.js):
 *
 *  - pinned PROGRAM: the current week is the first one not finished
 *    or skipped (dates don't matter), suggest its first item not yet
 *    logged - see programProgress.js.
 *  - pinned PLAN (no program): find whichever item in the plan was
 *    logged most recently, suggest the NEXT one in the plan's order,
 *    wrapping back to the start - matches a simple repeating split
 *    like Push/Pull/Legs, where "today" is just whatever comes next.
 *  - nothing pinned: no suggestion - the screen falls back to "pin
 *    something" or "free training".
 *
 * This is a pure read - it never changes the pin or logs anything.
 * The result is a plain description of the suggestion; the caller
 * decides what to do with it (show it, let the user start it, etc).
 * ------------------------------------------------------------------
 */

import * as ProgramRepo from './programRepository.js';
import * as PlanRepo from './planRepository.js';
import * as WorkoutRepo from './workoutRepository.js';
import * as RunRepo from './runRepository.js';
import * as SessionRepo from './sessionRepository.js';
import * as PinRepo from './pinRepository.js';
import { todayStr } from './storage.js';

/** A daily plan (e.g. a Daily Quest) is due every day, so "done" only counts for today. */
function isItemDoneToday(item) {
  const t = todayStr();
  return item.type === 'workout'
    ? WorkoutRepo.hasWorkoutBeenLoggedInRange(item.data.id, t, t)
    : RunRepo.hasRunTemplateBeenLoggedInRange(item.data.id, t, t);
}

export function resolveItem(item) {
  if (item.type === 'workout') { const w = WorkoutRepo.getWorkout(item.id); return w ? { type: 'workout', data: w } : null; }
  const r = RunRepo.getRunTemplate(item.id); return r ? { type: 'run', data: r } : null;
}

function planItems(plan) {
  return (plan.itemOrder || []).map(resolveItem).filter(Boolean);
}

/** Most recent date this specific item (workout or run template) was logged, or null if never. */
function lastLoggedDate(item) {
  if (item.type === 'workout') {
    const dates = SessionRepo.listSessions().filter(s => s.workoutId === item.data.id).map(s => s.date);
    return dates.length ? dates.sort().at(-1) : null;
  }
  const dates = RunRepo.listRuns().filter(r => r.runTemplateId === item.data.id).map(r => r.date);
  return dates.length ? dates.sort().at(-1) : null;
}

function computeFromProgram(programId) {
  const program = ProgramRepo.getProgram(programId);
  if (!program) return { source: 'none' };
  if (!program.weeks.length) return { source: 'none' };
  // Date-free: the current week is simply the first one not finished or skipped, and within
  // it the first item not yet logged - no matter how many days have passed.
  const state = ProgramRepo.getProgramState(program);
  if (state.finished) return { source: 'program-finished', program };
  const ws = state.weeks[state.currentIndex];
  const raw = ProgramRepo.nextItem(ws);
  return {
    source: 'program', program, week: ws.week, weekIndex: state.currentIndex, plan: ws.plan,
    weekCount: program.weeks.length,
    item: raw ? resolveItem(raw) : null,
    allDone: !raw, // only possible on a daily week: today's part is done, the week isn't yet
    daily: ws.daily,
    weekProgress: { doneCount: ws.doneCount, totalCount: ws.totalCount },
    daysProgress: ws.daily ? { done: ws.daysDone, total: ws.daysTotal } : null,
    // the whole week as a checklist for the Today screen
    weekItems: ws.items.map((it, i) => ({ item: resolveItem(it), done: !!ws.doneFlags[i], src: it })).filter(x => x.item),
  };
}

function computeFromPlan(planId) {
  const plan = PlanRepo.getPlan(planId);
  if (!plan) return { source: 'none' };
  const items = planItems(plan);
  if (!items.length) return { source: 'none', plan };
  if (plan.daily) {
    const next = items.find(it => !isItemDoneToday(it));
    return { source: 'plan', plan, item: next || null, allDone: !next, daily: true };
  }
  const dated = items.map(it => ({ it, date: lastLoggedDate(it) }));
  const everLogged = dated.filter(d => d.date);
  if (!everLogged.length) return { source: 'plan', plan, item: items[0] }; // never logged from this plan - start at the top
  everLogged.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)); // most recent first
  const lastItem = everLogged[0].it;
  const lastIndex = items.findIndex(it => it.type === lastItem.type && it.data.id === lastItem.data.id);
  const nextIndex = (lastIndex + 1) % items.length;
  return { source: 'plan', plan, item: items[nextIndex] };
}

export function computeTodaysWorkout() {
  const programId = PinRepo.getPinnedProgramId();
  if (programId) return computeFromProgram(programId);
  const planId = PinRepo.getPinnedPlanId();
  if (planId) return computeFromPlan(planId);
  return { source: 'none' };
}
