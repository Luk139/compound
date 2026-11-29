/**
 * habitAutoTrack.js
 * ------------------------------------------------------------------
 * Evaluates every habit that has an autoTrack config against today's
 * real data, and ticks it off automatically when the condition is
 * met - checked whenever the app is opened or the Habits/Today
 * screen is shown (the "Tier A" model: evaluated on open, not via an
 * exact-time background alarm, which is a meaningfully harder
 * separate feature deliberately deferred).
 *
 * A habit's autoTrack shape:
 *   { source: 'usage', packages: string[], comparison: 'under'|'over', thresholdMinutes: number }
 *   { source: 'health', dataType: 'steps'|'sleep'|'hydration'|'mindfulness', comparison: 'atLeast'|'atMost', thresholdValue: number }
 *   { source: 'workout' } - ticks if any workout or run was logged today, no plugin needed
 *   { source: 'journal' } - ticks if a journal entry exists for today, no plugin needed
 * packages: [] means "overall screen time" (every app combined), not just a specific one.
 * 'workout' and 'journal' are simple booleans against this app's own data, unlike 'usage' and
 * 'health' which depend on an external plugin and can genuinely be unavailable - so they never
 * return null the way those two can.
 *
 * This only ever adds a tick - it never removes one a person already set (manual or automatic),
 * so a correction someone makes by hand is never silently overwritten on the next check.
 * ------------------------------------------------------------------
 */

import * as HabitRepo from './habitRepository.js';
import * as UsageStatsRepo from './usageStatsRepository.js';
import * as HealthConnectRepo from './healthConnectRepository.js';
import * as SessionRepo from './sessionRepository.js';
import * as RunRepo from './runRepository.js';
import * as JournalRepo from './journalRepository.js';
import { todayStr } from './storage.js';

/** Whether an autoTrack condition is currently satisfied, given today's real data. Returns
 *  null (not true or false) when the reading is unavailable, so a plugin outage or missing
 *  permission never gets misread as "condition failed" and wrongly withholds a tick. */
async function isConditionMet(autoTrack) {
  if (autoTrack.source === 'usage') {
    const minutes = await UsageStatsRepo.getUsageMinutesToday(autoTrack.packages);
    if (minutes === null) return null;
    return autoTrack.comparison === 'under' ? minutes < autoTrack.thresholdMinutes : minutes > autoTrack.thresholdMinutes;
  }
  if (autoTrack.source === 'health') {
    const value = await HealthConnectRepo.getTodayValue(autoTrack.dataType);
    if (value === null) return null;
    return autoTrack.comparison === 'atLeast' ? value >= autoTrack.thresholdValue : value <= autoTrack.thresholdValue;
  }
  if (autoTrack.source === 'workout') {
    const today = todayStr();
    return SessionRepo.listSessions().some(s => s.date === today) || RunRepo.listRuns().some(r => r.date === today);
  }
  if (autoTrack.source === 'journal') {
    return JournalRepo.journalEntriesByDate(todayStr()).length > 0;
  }
  return null;
}

/** Checks every auto-trackable habit not already marked done today, and ticks off any whose
 *  condition is met. Returns the list of habit names that got newly ticked, so the caller can
 *  surface a toast/notification if it wants to - this function itself stays silent. */
export async function runAutoTrackChecks() {
  const today = todayStr();
  const habits = HabitRepo.listHabits({ includePrivate: true }).filter(h => h.autoTrack);
  const newlyTicked = [];
  for (const habit of habits) {
    if (HabitRepo.isHabitDoneOnDate(habit.id, today)) continue;
    // one habit's source failing (e.g. Health not available on this phone) must not stop the
    // others from being checked - before, a throwing 'health' habit skipped 'workout' habits too
    let met = null;
    try { met = await isConditionMet(habit.autoTrack); } catch (e) { met = null; }
    if (met === true) {
      HabitRepo.toggleHabitLog(habit.id, today);
      newlyTicked.push(habit.name);
    }
  }
  return newlyTicked;
}
