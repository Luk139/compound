/**
 * programProgress.js
 * ------------------------------------------------------------------
 * Date-free program progress. A program is followed strictly top to
 * bottom: week 1's plan item by item, then week 2, and so on. A week
 * never ends because time passed - only when every item in it has
 * been logged, or when it's skipped by hand.
 *
 * Progress lives on the program itself:
 *   program.progress = {
 *     done:    { [weekId]: [sessionId | runId, ...] },
 *     skipped: [weekId, ...],
 *   }
 * A logged session/run only counts for a week if its id is in that
 * week's list, so deleting the session automatically "un-does" the
 * item, and the same workout reused in several weeks never shows as
 * done everywhere at once.
 *
 * Daily plans (e.g. a challenge's Daily Quest) work per day instead:
 * a day counts once every item was logged that day, and the week is
 * finished after 7 completed days (not 7 calendar days).
 *
 * Pure functions over the whole data object, no imports, so the exact
 * same file runs on the phone (www/js/data) and the website
 * (website/js). GENERATED COPY in both places - edit both together.
 * ------------------------------------------------------------------
 */

export const DAILY_DAYS_PER_WEEK = 7;

function emptyProgress() { return { done: {}, skipped: [] }; }

/** A plan's items ({type, id}) whose workout/run template still exists. */
function planItems(data, plan) {
  if (!plan) return [];
  return (plan.itemOrder || []).filter(it =>
    it.type === 'workout' ? !!(data.workouts || {})[it.id] : !!(data.runTemplates || {})[it.id]);
}

/** Looks up a logged session or run by id -> { type, templateId, date } or null if it's gone. */
function logInfo(data, logId) {
  const s = (data.sessions || {})[logId];
  if (s) return { id: logId, type: 'workout', templateId: s.workoutId, date: s.date };
  const r = (data.runs || {})[logId];
  if (r) return { id: logId, type: 'run', templateId: r.runTemplateId || null, date: r.date };
  return null;
}

/** Marks items done in order, each log can only satisfy one item (same workout twice in a week = needs 2 logs). */
function matchItems(items, logs) {
  const used = new Set();
  return items.map(it => {
    const hit = logs.find(l => !used.has(l.id) && l.type === it.type && l.templateId === it.id);
    if (hit) used.add(hit.id);
    return !!hit;
  });
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}

/**
 * Programs saved before this change had no `progress`, only a startDate that decided the
 * week by the calendar. Converts that once: everything logged inside each week's old date
 * window is credited to that week, then the normal top-down rule takes over.
 * Returns true if it changed anything (caller should persist).
 */
export function ensureProgress(data, program, today) {
  if (!program || program.progress) return false;
  program.progress = emptyProgress();
  if (program.startDate && program.weeks && program.weeks.length) {
    const elapsed = daysBetween(program.startDate, today);
    if (elapsed >= 0) {
      const currentIndex = Math.min(Math.floor(elapsed / 7), program.weeks.length - 1);
      const allLogs = [
        ...Object.values(data.sessions || {}).map(s => logInfo(data, s.id)),
        ...Object.values(data.runs || {}).map(r => logInfo(data, r.id)),
      ].filter(Boolean);
      const used = new Set();
      for (let i = 0; i <= currentIndex; i++) {
        const week = program.weeks[i];
        const plan = week.planId ? (data.plans || {})[week.planId] : null;
        const items = planItems(data, plan);
        const start = addDays(program.startDate, i * 7);
        const end = addDays(start, 6);
        const inRange = allLogs.filter(l => !used.has(l.id) && l.date >= start && l.date <= end
          && items.some(it => it.type === l.type && it.id === l.templateId));
        let credited;
        if (plan && plan.daily) {
          credited = inRange;
        } else {
          const taken = new Set();
          credited = [];
          items.forEach(it => {
            const hit = inRange.find(l => !taken.has(l.id) && l.type === it.type && l.templateId === it.id);
            if (hit) { taken.add(hit.id); credited.push(hit); }
          });
        }
        credited.forEach(l => used.add(l.id));
        if (credited.length) program.progress.done[week.id] = credited.map(l => l.id);
      }
      // A program whose whole calendar span is already over counts as finished: its leftover
      // gaps are marked skipped so it doesn't suddenly reopen. A program still running keeps
      // its gaps open, so you continue at the first thing you haven't done (skip by hand).
      if (elapsed >= program.weeks.length * 7) {
        program.weeks.forEach((w, i) => {
          if (!weekStatus(data, program, i, today).complete) program.progress.skipped.push(w.id);
        });
      }
    }
  }
  return true;
}

/** Everything about one week: its items, which are done, and whether the week is finished. */
export function weekStatus(data, program, index, today) {
  const week = program.weeks[index];
  const progress = program.progress || emptyProgress();
  const plan = week && week.planId ? (data.plans || {})[week.planId] : null;
  const items = planItems(data, plan);
  const logs = ((progress.done || {})[week.id] || []).map(id => logInfo(data, id)).filter(Boolean);
  const skipped = (progress.skipped || []).includes(week.id);
  const daily = !!(plan && plan.daily);

  if (daily) {
    const byDate = {};
    logs.forEach(l => { (byDate[l.date] = byDate[l.date] || []).push(l); });
    const daysDone = Object.values(byDate).filter(dayLogs => items.length && matchItems(items, dayLogs).every(Boolean)).length;
    const doneFlags = matchItems(items, byDate[today] || []);
    return {
      week, plan, items, doneFlags, daily, skipped,
      doneCount: doneFlags.filter(Boolean).length, totalCount: items.length,
      daysDone, daysTotal: DAILY_DAYS_PER_WEEK,
      complete: items.length === 0 || daysDone >= DAILY_DAYS_PER_WEEK,
    };
  }
  const doneFlags = matchItems(items, logs);
  const doneCount = doneFlags.filter(Boolean).length;
  return {
    week, plan, items, doneFlags, daily, skipped,
    doneCount, totalCount: items.length,
    complete: doneCount === items.length, // a week with no plan/items has nothing to do, so it's passed straight through
  };
}

/**
 * The whole program at a glance: per-week status ('done' | 'skipped' | 'current' | 'upcoming'),
 * the current week's index (or -1 when every week is done/skipped = program finished).
 */
export function programState(data, program, today) {
  const weeks = (program.weeks || []).map((_, i) => weekStatus(data, program, i, today));
  let currentIndex = -1;
  weeks.forEach((w, i) => {
    if (w.skipped) w.status = 'skipped';
    else if (w.complete) w.status = 'done';
    else if (currentIndex === -1) { w.status = 'current'; currentIndex = i; }
    else w.status = 'upcoming';
  });
  const finishedCount = weeks.filter(w => w.status === 'done' || w.status === 'skipped').length;
  return { weeks, currentIndex, finished: weeks.length > 0 && currentIndex === -1, finishedCount };
}

/** The first not-done item of the current week (top to bottom), or null. */
export function nextItem(ws) {
  if (!ws) return null;
  const i = ws.doneFlags.findIndex(d => !d);
  return i === -1 ? null : ws.items[i];
}

/**
 * Call right after a NEW session or run was saved. If the pinned program's current week still
 * has an open slot for this workout/run, the log is credited to that week. Logging something
 * that isn't in the current week (free training) doesn't touch the program.
 * Returns true if the program changed (caller should persist).
 */
export function recordLogged(data, logId, today) {
  const program = data.pinnedProgramId ? (data.programs || {})[data.pinnedProgramId] : null;
  if (!program) return false;
  ensureProgress(data, program, today);
  const log = logInfo(data, logId);
  if (!log || !log.templateId) return false;
  const state = programState(data, program, today);
  if (state.currentIndex === -1) return false;
  const ws = state.weeks[state.currentIndex];
  // daily weeks look at the log's own day; normal weeks just need any open slot
  const flags = ws.daily ? weekStatus(data, program, state.currentIndex, log.date).doneFlags : ws.doneFlags;
  const open = ws.items.some((it, i) => !flags[i] && it.type === log.type && it.id === log.templateId);
  if (!open) return false;
  const done = program.progress.done;
  if (!done[ws.week.id]) done[ws.week.id] = [];
  if (!done[ws.week.id].includes(logId)) done[ws.week.id].push(logId);
  return true;
}

export function skipWeek(program, weekId) {
  if (!program.progress) program.progress = emptyProgress();
  if (!program.progress.skipped.includes(weekId)) program.progress.skipped.push(weekId);
}

export function unskipWeek(program, weekId) {
  if (!program.progress) return;
  program.progress.skipped = program.progress.skipped.filter(id => id !== weekId);
}

/** Back to week 1, nothing done. Logged sessions/runs themselves are kept. */
export function restartProgram(program) {
  program.progress = emptyProgress();
}

/** Which program week a logged session/run was credited to, or null - used to keep deload sessions out of "last time". */
export function weekForLog(data, logId) {
  for (const program of Object.values(data.programs || {})) {
    const done = (program.progress && program.progress.done) || {};
    for (const week of program.weeks || []) {
      if ((done[week.id] || []).includes(logId)) return { program, week };
    }
  }
  return null;
}

/**
 * For a plan opened on its own: the program week it belongs to. Prefers the pinned program,
 * and within a program the current week if it uses this plan, otherwise the first open week
 * that does (a shared deload plan in weeks 4 and 8 shows week 4 until that's done).
 */
export function programWeekForPlan(data, planId, today) {
  const programs = Object.values(data.programs || {});
  programs.sort((a, b) => (b.id === data.pinnedProgramId) - (a.id === data.pinnedProgramId));
  for (const program of programs) {
    if (!(program.weeks || []).some(w => w.planId === planId)) continue;
    const state = programState(data, program, today);
    const cur = state.currentIndex !== -1 && state.weeks[state.currentIndex].week.planId === planId ? state.currentIndex : -1;
    let index = cur !== -1 ? cur : state.weeks.findIndex(w => w.week.planId === planId && (w.status === 'current' || w.status === 'upcoming'));
    if (index === -1) index = state.weeks.findIndex(w => w.week.planId === planId);
    return { program, index, ws: state.weeks[index], isCurrent: index === state.currentIndex };
  }
  return null;
}
