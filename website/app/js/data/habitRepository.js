/**
 * habitRepository.js
 * ------------------------------------------------------------------
 * Two things live here:
 *   - Habit: a named thing you're tracking (e.g. "10k steps", "Read").
 *     No per-habit color - every habit shares one fixed color on the
 *     calendar (see ui/screens/calendar.js), since the point is
 *     "did I do my habits that day", not distinguishing which one.
 *     `intervalDays` is optional - omitted (or 1) means a normal daily
 *     habit; a number N means "only needs doing every N days" (e.g. a
 *     supplement taken every 5 days), and daysUntilDue() below is what
 *     turns that into a "due today" / "next in 4d" status instead of
 *     expecting a checkmark every single day.
 *   - HabitLog: one row per (habit, date) marking that habit done on
 *     that date. Deleting the log for a date un-checks it; there's no
 *     "not done" record, only presence/absence of a log row.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData, todayStr } from './storage.js';
import { getHidePrivateHabits } from './uiPreferences.js';

/** Habits to show. Private ones are left out while "Hide private habits" is on, so every screen
 *  (and the widget) hides them without knowing about it. Pass { includePrivate: true } for logic
 *  that must see every habit, like auto-tracking. */
export function listHabits({ includePrivate = false } = {}) {
  const hide = !includePrivate && getHidePrivateHabits();
  return Object.values(getData().habits).filter(h => !(hide && h.private)).sort((a, b) => a.name.localeCompare(b.name));
}
/** False for a private habit while private habits are hidden on this device. */
export function isHabitVisible(habitOrId) {
  const h = typeof habitOrId === 'string' ? getHabit(habitOrId) : habitOrId;
  return !!h && !(h.private && getHidePrivateHabits());
}

export function getHabit(id) {
  return getData().habits[id];
}

export function createHabit(name, intervalDays) {
  const data = getData();
  const id = uid();
  data.habits[id] = { id, name, intervalDays: intervalDays && intervalDays > 1 ? intervalDays : null, createdAt: todayStr() };
  persist();
  return data.habits[id];
}

export function updateHabit(id, patch) {
  const data = getData();
  const habit = data.habits[id];
  if (!habit) return;
  if ('intervalDays' in patch) recordIntervalChange(habit, patch.intervalDays, todayStr());
  Object.assign(habit, patch);
  persist();
}

/* ---------------------------------------------------------------
 * Interval history
 * Changing a habit's interval (e.g. D3K2 from every 5 to every 3 days)
 * must not rewrite the past: days before the change are scored against
 * the old interval, days after against the new one. Each habit can carry
 * `intervalHistory: [{ from: 'YYYY-MM-DD', days: N }, ...]`, sorted by
 * `from`. Habits without it simply use their current interval for all time.
 * --------------------------------------------------------------- */
function normInterval(n) { return n && n > 1 ? n : 1; }

/** The interval (in days) that was in effect for this habit on a given date. */
export function intervalOn(habit, dateStr) {
  // "N times per week" habits (e.g. Exercise 5x/week) expect 5/7 of a log per day, so hitting
  // the weekly target reads 100% - expressed here as an average interval of 7/N days
  if (habit.weeklyTarget && habit.weeklyTarget < 7) return 7 / habit.weeklyTarget;
  const hist = habit.intervalHistory;
  if (!hist || !hist.length) return normInterval(habit.intervalDays);
  let days = hist[0].days;
  for (const seg of hist) { if (seg.from <= dateStr) days = seg.days; else break; }
  return normInterval(days);
}

/** How many times the habit should have been done between two dates (inclusive), with each
 *  day counted against the interval in effect on that day - a 5-day habit contributes 1/5 per day. */
export function expectedOccurrences(habit, fromStr, toStr) {
  let total = 0;
  const d = new Date(fromStr + 'T00:00:00Z');
  for (let i = 0; i < 3660; i++) {
    const ds = d.toISOString().slice(0, 10);
    if (ds > toStr) break;
    total += 1 / intervalOn(habit, ds);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return total;
}

/** Call before changing habit.intervalDays: appends the new interval to the history, starting
 *  at dateStr. The first change seeds the history with the old interval from createdAt. A second
 *  change on the same day replaces the first instead of stacking. */
export function recordIntervalChange(habit, newInterval, dateStr) {
  const oldDays = normInterval(habit.intervalDays);
  const newDays = normInterval(newInterval);
  const hist = habit.intervalHistory && habit.intervalHistory.length
    ? habit.intervalHistory
    : [{ from: habit.createdAt || dateStr, days: oldDays }];
  if (oldDays === newDays) return;
  const kept = hist.filter(seg => seg.from < dateStr);
  if (!kept.length) kept.push({ from: hist[0].from, days: newDays });
  else if (kept[kept.length - 1].days !== newDays) kept.push({ from: dateStr, days: newDays });
  habit.intervalHistory = kept;
}

export function deleteHabit(id) {
  const data = getData();
  delete data.habits[id];
  Object.entries(data.habitLogs).forEach(([logId, log]) => { if (log.habitId === id) delete data.habitLogs[logId]; });
  persist();
}

/** All habit ids logged as done on this date. */
export function habitsLoggedOnDate(dateStr) {
  return Object.values(getData().habitLogs).filter(l => l.date === dateStr).map(l => l.habitId);
}

export function isHabitDoneOnDate(habitId, dateStr) {
  return Object.values(getData().habitLogs).some(l => l.habitId === habitId && l.date === dateStr);
}

/* ---- "N times per week" habits ---- */
export function isWeeklyHabit(habit) { return !!(habit && habit.weeklyTarget && habit.weeklyTarget < 7); }
function mondayOfStr(ds) {
  const d = new Date(ds + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
function plusDays(ds, n) { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
/** How many different days of the Monday-Sunday week around `dateStr` the habit was logged. */
export function weekDoneCount(habitId, dateStr) {
  const mon = mondayOfStr(dateStr), sun = plusDays(mon, 6);
  const days = new Set();
  for (const l of Object.values(getData().habitLogs)) if (l.habitId === habitId && l.date >= mon && l.date <= sun) days.add(l.date);
  return days.size;
}
/** A weekly habit's day that wasn't logged, in a week where the target was already reached:
 *  a planned rest day, not a skipped one. Works for past weeks too, so old weeks show it. */
export function isRestDay(habit, dateStr) {
  if (typeof habit === 'string') habit = getHabit(habit);
  if (!isWeeklyHabit(habit) || isHabitDoneOnDate(habit.id, dateStr)) return false;
  return weekDoneCount(habit.id, dateStr) >= habit.weeklyTarget;
}

/** Toggles a habit's done-state for a date - logs it if not already, un-logs it if it was. */
export function toggleHabitLog(habitId, dateStr) {
  const data = getData();
  const existing = Object.entries(data.habitLogs).find(([, l]) => l.habitId === habitId && l.date === dateStr);
  if (existing) {
    delete data.habitLogs[existing[0]];
  } else {
    const id = uid();
    data.habitLogs[id] = { id, habitId, date: dateStr };
  }
  persist();
}

/** Whether any habit at all was logged on this date - used for the calendar's habit dot. */
export function anyHabitLoggedOnDate(dateStr) {
  return Object.values(getData().habitLogs).some(l => l.date === dateStr && isHabitVisible(l.habitId));
}

/** The most recent date (on or before referenceDate) this habit was logged, or null if never. */
export function lastLoggedOnOrBefore(habitId, referenceDate) {
  const dates = Object.values(getData().habitLogs)
    .filter(l => l.habitId === habitId && l.date <= referenceDate)
    .map(l => l.date)
    .sort();
  return dates.length ? dates[dates.length - 1] : null;
}

function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}

/**
 * For an interval habit, works out where it stands relative to a given date:
 * `{ dueToday: bool, daysUntilDue: number|null }` - daysUntilDue is null when
 * dueToday is true (matches the "Take today" vs "Next in 4d" style status).
 * Daily habits (no intervalDays) are always dueToday - this function is only
 * meaningful for interval habits, but is safe to call on any habit.
 */
export function habitDueStatus(habitId, referenceDate) {
  const habit = getHabit(habitId);
  if (habit && isWeeklyHabit(habit)) {
    // "N times per week": open every day until the week's target is reached, after that the
    // remaining days of that week are rest days (shown as ×, not counted against the habit)
    return isRestDay(habit, referenceDate) ? { dueToday: false, daysUntilDue: null, rest: true } : { dueToday: true, daysUntilDue: null };
  }
  if (!habit || !habit.intervalDays || habit.intervalDays <= 1) return { dueToday: true, daysUntilDue: null };
  if (isHabitDoneOnDate(habitId, referenceDate)) return { dueToday: true, daysUntilDue: null }; // already logged today - "due" and "done" agree
  const last = lastLoggedOnOrBefore(habitId, referenceDate);
  if (!last) return { dueToday: true, daysUntilDue: null }; // never logged - due now
  const elapsed = daysBetween(last, referenceDate);
  if (elapsed >= habit.intervalDays) return { dueToday: true, daysUntilDue: null };
  return { dueToday: false, daysUntilDue: habit.intervalDays - elapsed };
}
