/**
 * screens/habits.js
 * ------------------------------------------------------------------
 * A Habit is a name plus an optional interval (see
 * data/habitRepository.js) - daily by default, or "every N days" for
 * things like a supplement that doesn't need a checkmark every single
 * day. Logging is per-date (HabitLog), which is what lets any logged
 * day show up on the Calendar with a single fixed habit color
 * (screens/calendar.js), the same way a session or run day does.
 *
 * Redesigned around a week-banded grid (one calendar week visible at
 * a time, paged with prev/next) plus a month-long area chart and a
 * per-habit consistency "Analysis" panel - modeled on a reference
 * habit-tracker spreadsheet the user specifically wanted to match,
 * adapted so the grid itself never needs horizontal scrolling on a
 * phone screen the way the original spreadsheet does.
 *
 * Reached only via the Home screen's grid (not a bottom tab), so
 * this always has a back arrow back to Home.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, emptyState } from '../helpers.js';
import { pop } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as HabitRepo from '../../data/habitRepository.js';
import * as UsageStatsRepo from '../../data/usageStatsRepository.js';
import * as HealthConnectRepo from '../../data/healthConnectRepository.js';
import { todayStr, daysBetween } from '../../data/storage.js';

const WEEK_COLORS = ['wk1', 'wk2', 'wk3', 'wk4', 'wk5'];
const DOW_LABELS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

let viewWeekStart = null; // ISO date string for the Monday of the currently-viewed week

/** Exposed for testing - lets a regression test verify the exact date being navigated to,
 *  rather than inferring it from rendered text (which repeats every 5 weeks and can't tell two
 *  different real calendar weeks apart on its own). */
export function getViewWeekStart() { return viewWeekStart; }

// Formats using local calendar components rather than toISOString(), which converts through
// UTC - in any timezone ahead of UTC (e.g. Germany), that silently shifted every date back by a
// day, and since viewWeekStart gets fed back through addDays() on every click, the error
// compounded with each press instead of staying constant - exactly the "non-deterministic"
// week jumps this was causing.
function formatLocalDate(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function mondayOf(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const offset = (d.getDay() + 6) % 7; // 0 = Monday
  d.setDate(d.getDate() - offset);
  return formatLocalDate(d);
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return formatLocalDate(d);
}
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A real, unambiguous date range for the week header - replaces an earlier cyclic "Week N"
 *  label that never corresponded to any actual week number and kept confusing people whenever
 *  its internal reference point had to change to fix an unrelated bug. */
function formatWeekRange(startStr, endStr) {
  const start = new Date(startStr + 'T00:00:00');
  const end = new Date(endStr + 'T00:00:00');
  const startLabel = `${MONTH_ABBR[start.getMonth()]} ${start.getDate()}`;
  const endLabel = start.getMonth() === end.getMonth() ? `${end.getDate()}` : `${MONTH_ABBR[end.getMonth()]} ${end.getDate()}`;
  return `${startLabel} - ${endLabel}`;
}
/** Which of the 5 rotating colors to show for a given Monday - counted from a single fixed
 *  reference Monday so the cycle is perfectly continuous no matter how far back you navigate.
 *  Only the color depends on this now (the "Week N" number it used to also drive was removed
 *  entirely in favor of a real date range above, since it never corresponded to anything
 *  meaningful and kept causing confusion whenever this reference point had to change). A
 *  "resets per calendar month, based on day-of-month" version was tried and reverted - it
 *  avoided showing a big number that didn't match the month, but that concern no longer applies
 *  with no number displayed at all, and it reintroduced the identical color-skipping bug at
 *  month boundaries this is meant to prevent. */
const WEEK_CYCLE_EPOCH = mondayOf('2024-01-01');
function weekIndexInMonth(mondayStr) {
  const d = new Date(mondayStr + 'T00:00:00');
  return Math.round((d - new Date(WEEK_CYCLE_EPOCH + 'T00:00:00')) / 604800000);
}

/** Interval-aware consistency, matching the website's logic exactly: a habit due every N days
 *  scores against how many times it *should* have happened in the window, not against daily
 *  expectations - so an on-schedule interval habit reads 100%, same as a daily habit done daily. */
function habitConsistencyScore(habit, windowDays = 60) {
  // Never judge a habit against a longer window than it has actually existed - otherwise a
  // habit logged perfectly every single day since it was created still reads well under 100%,
  // simply because the window assumed a longer history than the habit actually has.
  const daysSinceCreated = habit.createdAt ? Math.max(1, daysBetween(habit.createdAt, todayStr()) + 1) : windowDays;
  const effectiveWindow = Math.min(windowDays, daysSinceCreated);
  const logs = [];
  for (let i = 0; i < effectiveWindow; i++) {
    const ds = addDays(todayStr(), -i);
    if (HabitRepo.isHabitDoneOnDate(habit.id, ds)) logs.push(ds);
  }
  if (!logs.length) return 0;
  // each day is judged against the interval in effect on that day, so changing a habit's
  // interval later doesn't retroactively turn on-schedule past logs into "misses"
  const windowStart = addDays(todayStr(), -(effectiveWindow - 1));
  const expected = Math.max(1, Math.round(HabitRepo.expectedOccurrences(habit, windowStart, todayStr())));
  return Math.min(100, Math.round((logs.length / expected) * 100));
}

function areaChartSvg(points, color) {
  if (points.length < 2) return '';
  const w = 300, h = 50, pad = 2;
  const stepX = (w - pad * 2) / (points.length - 1);
  const coords = points.map((p, i) => ({ x: pad + i * stepX, y: h - pad - (p / 100) * (h - pad * 2) }));
  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area = `${line} L${coords[coords.length - 1].x.toFixed(1)},${h} L${coords[0].x.toFixed(1)},${h} Z`;
  return `
    <svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="display:block;width:100%;">
      <defs><linearGradient id="habitAreaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="${color}" stop-opacity="0.03"/>
      </linearGradient></defs>
      <path d="${area}" fill="url(#habitAreaGrad)"/>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="1.8"/>
    </svg>`;
}

export function renderHabitsRoot() {
  setTopbar({ title: 'Habits', action: () => openHabitFormModal(null) });
  const habits = HabitRepo.listHabits();
  if (!habits.length) {
    $app.innerHTML = emptyState('No habits yet', 'Add something you want to track daily, like "10k steps" or "Read" - or set an interval for things like a supplement you only take every few days.');
    return;
  }
  if (!viewWeekStart) viewWeekStart = mondayOf(todayStr());
  const weekIdx = ((weekIndexInMonth(viewWeekStart) % 5) + 5) % 5;
  const weekColor = `var(--${WEEK_COLORS[weekIdx]})`;
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(viewWeekStart, i));
  const monthLabel = new Date(viewWeekStart + 'T00:00:00').toLocaleString('en', { month: 'long' });

  // Month-long area chart: daily completion % for the calendar month containing the viewed week
  const monthDate = new Date(viewWeekStart + 'T00:00:00');
  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
  const dailyPct = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (ds > todayStr()) break;
    // Only count a habit toward the day's total if it was actually due that day - otherwise an
    // interval habit (e.g. every 5 days) drags the percentage down on days it was never supposed
    // to be logged, which is exactly the bug that made this read well below 100% even when every
    // habit was perfectly on schedule.
    const dueHabits = habits.filter(h => HabitRepo.habitDueStatus(h.id, ds).dueToday);
    const doneCount = dueHabits.filter(h => HabitRepo.isHabitDoneOnDate(h.id, ds)).length;
    dailyPct.push(dueHabits.length ? Math.round((doneCount / dueHabits.length) * 100) : 100);
  }

  const totalLogsThisMonth = dailyPct.reduce((sum, pct) => sum + Math.round((pct / 100) * habits.length), 0);
  const overallPct = dailyPct.length ? Math.round(dailyPct.reduce((a, b) => a + b, 0) / dailyPct.length) : 0;

  $app.innerHTML = `
    <div class="card-title" style="font-size:16px;">${monthLabel}</div>
    <div class="card-sub" style="margin-bottom:12px;">- Habit Tracker -</div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:16px;">
      <div style="background:var(--surface-2); border-radius:8px; padding:8px;"><div style="font-size:10px;color:var(--text-faint);">Habits</div><div style="font-size:15px;color:var(--text);font-weight:500;">${habits.length}</div></div>
      <div style="background:var(--surface-2); border-radius:8px; padding:8px;"><div style="font-size:10px;color:var(--text-faint);">Logged this month</div><div style="font-size:15px;color:var(--text);font-weight:500;">${totalLogsThisMonth}</div></div>
      <div style="background:var(--surface-2); border-radius:8px; padding:8px; grid-column:span 2;">
        <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span style="font-size:10px;color:var(--text-faint);">Progress</span><span style="font-size:11px;color:var(--text);">${overallPct}%</span></div>
        <div style="height:5px;background:var(--surface-3);border-radius:3px;overflow:hidden;"><div style="height:100%;width:${overallPct}%;background:${weekColor};"></div></div>
      </div>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
      <button type="button" id="weekPrevBtn" class="btn ghost small" style="padding:4px 10px;">‹</button>
      <span style="background:${weekColor};color:#141414;font-size:12px;font-weight:600;letter-spacing:.06em;padding:6px 14px;">${formatWeekRange(weekDates[0], weekDates[6])}${viewWeekStart === mondayOf(todayStr()) ? ' · This week' : ''}</span>
      <button type="button" id="weekNextBtn" class="btn ghost small" style="padding:4px 10px;${viewWeekStart >= mondayOf(todayStr()) ? 'opacity:0.3;cursor:default;' : ''}" ${viewWeekStart >= mondayOf(todayStr()) ? 'disabled title="This is the current week - there\'s nothing further ahead to show"' : ''}>›</button>
    </div>

    <div style="display:flex;gap:6px;margin-bottom:2px;padding-left:102px;">
      ${weekDates.map(ds => `<span style="flex:1;font-size:11px;font-family:var(--font-mono);color:${weekColor};text-align:center;">${DOW_LABELS[new Date(ds + 'T00:00:00').getDay() === 0 ? 6 : new Date(ds + 'T00:00:00').getDay() - 1]}</span>`).join('')}
    </div>
    <div id="habitGrid"></div>
    <div id="habitPctRow" style="display:flex;gap:6px;margin-top:8px;padding-left:102px;"></div>

    <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);">
      <span style="font-size:11px;color:var(--text-dim);">Progress this month</span>
      <div style="margin-top:4px;">${areaChartSvg(dailyPct, weekColor)}</div>
    </div>

    <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);">
      <span style="font-size:11px;color:var(--text-dim);">Analysis</span>
      <div id="habitAnalysis" style="margin-top:8px;"></div>
    </div>

    <div style="display:flex; gap:8px; margin-top:20px;">
      <button class="btn secondary block" id="logOtherDateBtn">${icon('layers')} Log a different date</button>
    </div>
    <div id="habitEditList" style="margin-top:16px;"></div>
  `;

  // Grid - real checkboxes, wired to toggleHabitLog
  const grid = document.getElementById('habitGrid');
  let gridHtml = '';
  const doneCountPerDay = weekDates.map(() => 0);
  const dueCountPerDay = weekDates.map(() => 0);
  habits.forEach(h => {
    const dueStatus = h.intervalDays ? HabitRepo.habitDueStatus(h.id, todayStr()) : null;
    const alreadyDoneToday = HabitRepo.isHabitDoneOnDate(h.id, todayStr());
    gridHtml += `<div style="display:flex;gap:6px;align-items:center;min-height:54px;border-bottom:1px solid var(--border);">`;
    gridHtml += `<div style="width:96px;flex-shrink:0;">
      <div style="font-size:13px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(h.name)}</div>
      ${dueStatus && !alreadyDoneToday ? (dueStatus.dueToday
        ? `<div style="font-size:10px;letter-spacing:.06em;color:var(--green);font-weight:600;">DUE TODAY</div>`
        : `<div style="font-size:10px;color:var(--text-faint);">not yet · ${dueStatus.daysUntilDue}d</div>`) : ''}
    </div>`;
    weekDates.forEach((ds, di) => {
      const done = HabitRepo.isHabitDoneOnDate(h.id, ds);
      // Was this specific day actually a day this habit was due, independent of today's status -
      // an interval habit isn't "missed" on a day it was never supposed to happen, and showing an
      // empty checkbox there looked exactly like a missed day with no way to tell the difference.
      const dueThatDay = !h.intervalDays || HabitRepo.habitDueStatus(h.id, ds).dueToday || done;
      if (done) doneCountPerDay[di]++;
      if (dueThatDay) dueCountPerDay[di]++;
      const future = ds > todayStr();
      gridHtml += `<div style="flex:1;display:flex;justify-content:center;">
        <div data-habitcell="${h.id}|${ds}" style="cursor:${future ? 'default' : 'pointer'};opacity:${future ? '0.35' : dueThatDay ? '1' : '0.4'};">
          ${done
            ? `<svg width="22" height="22" viewBox="0 0 20 20"><rect width="20" height="20" rx="3" fill="${weekColor}"/><path d="M5 10.5l3 3L15 6.5" stroke="var(--bg)" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`
            : !dueThatDay
              ? `<svg width="22" height="22" viewBox="0 0 20 20"><rect x="1" y="1" width="18" height="18" rx="3" fill="none" stroke="var(--border)" stroke-width="1.4"/><path d="M6 6l8 8M14 6l-8 8" stroke="var(--text-faint)" stroke-width="1.4" stroke-linecap="round"/></svg>`
              : `<svg width="22" height="22" viewBox="0 0 20 20"><rect x="1" y="1" width="18" height="18" rx="3" fill="none" stroke="${weekColor}" stroke-opacity="0.75" stroke-width="1.5"/></svg>`}
        </div>
      </div>`;
    });
    gridHtml += `</div>`;
  });
  grid.innerHTML = gridHtml;
  grid.querySelectorAll('[data-habitcell]').forEach(cell => {
    const [habitId, ds] = cell.dataset.habitcell.split('|');
    if (ds > todayStr()) return; // can't log the future
    cell.addEventListener('click', () => {
      HabitRepo.toggleHabitLog(habitId, ds);
      requestRender();
    });
  });

  const pctRow = document.getElementById('habitPctRow');
  pctRow.innerHTML = doneCountPerDay.map((c, i) => `<span style="flex:1;font-size:11px;font-family:var(--font-mono);color:${weekColor};text-align:center;">${weekDates[i] > todayStr() ? '' : dueCountPerDay[i] ? Math.round((c / dueCountPerDay[i]) * 100) : 100}</span>`).join('');

  // Analysis - interval-aware consistency per habit
  const analysis = document.getElementById('habitAnalysis');
  analysis.innerHTML = habits.map((h, i) => {
    const score = habitConsistencyScore(h);
    const color = score >= 90 ? 'var(--score-top)' : score >= 75 ? 'var(--score-good)' : score >= 50 ? 'var(--score-mid)' : 'var(--score-low)';
    return `<div style="display:flex;align-items:center;gap:10px;min-height:38px;border-bottom:1px solid var(--border);">
      <span style="width:96px;font-size:13px;color:var(--text);flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(h.name)}</span>
      <div style="flex:1;height:10px;background:var(--surface-3);overflow:hidden;"><div style="height:100%;width:${score}%;background:${color};"></div></div>
      <span style="font-size:12px;font-family:var(--font-mono);color:var(--text-dim);width:40px;text-align:right;">${score}%</span>
    </div>`;
  }).join('');

  // Edit/manage list - kept simple, below everything else
  const editList = document.getElementById('habitEditList');
  editList.innerHTML = `<div class="section-label">Manage habits</div>` + habits.map(h => `
    <div class="card-row" style="padding:8px 0;border-bottom:1px solid var(--border);">
      <span style="font-size:13px;color:var(--text);">${esc(h.name)}${h.intervalDays ? ` <span style="color:var(--text-faint);font-size:11px;">· every ${h.intervalDays}d</span>` : ''}${h.weeklyTarget ? ` <span style="color:var(--text-faint);font-size:11px;">· ${h.weeklyTarget}x/week</span>` : ''}${h.autoTrack ? ` <span class="chip c-habit" style="font-size:9px;padding:1px 6px;">auto</span>` : ''}</span>
      <button type="button" class="btn ghost small" data-edit="${h.id}">${icon('edit')}</button>
    </div>`).join('');
  editList.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => openHabitFormModal(HabitRepo.getHabit(b.dataset.edit))));

  document.getElementById('weekPrevBtn').onclick = () => { viewWeekStart = addDays(viewWeekStart, -7); requestRender(); };
  document.getElementById('weekNextBtn').onclick = () => {
    const currentWeekStart = mondayOf(todayStr());
    if (viewWeekStart >= currentWeekStart) return; // already on the current week - nothing further to show
    viewWeekStart = addDays(viewWeekStart, 7);
    requestRender();
  };
  document.getElementById('logOtherDateBtn').onclick = () => openLogForDateModal();
}

export function openHabitFormModal(habit) {
  const isEdit = !!habit;
  let pendingAutoTrack = isEdit ? (habit.autoTrack || null) : null;
  const usageAvailable = UsageStatsRepo.isAvailable();
  const healthAvailable = HealthConnectRepo.isAvailable();
  const root = openModal(`
    <h2>${isEdit ? 'Edit Habit' : 'New Habit'}</h2>
    <div class="field"><label>Name</label><input type="text" id="habitName" placeholder="e.g. 10k steps" value="${isEdit ? esc(habit.name) : ''}" /></div>
    <div class="field"><label>Repeats every (optional)</label>
      <input type="number" inputmode="numeric" id="habitInterval" placeholder="every day" value="${isEdit && habit.intervalDays ? habit.intervalDays : ''}" style="width:100px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);" /> days
      <p style="color:var(--text-dim);font-size:11px;margin-top:6px;">Leave blank for a normal daily habit. Set a number for something like a supplement you only take every few days.</p>
    </div>
    <div class="field"><label>Or: target per week (optional)</label>
      <input type="number" inputmode="numeric" id="habitWeekly" min="1" max="6" placeholder="7" value="${isEdit && habit.weeklyTarget ? habit.weeklyTarget : ''}" style="width:100px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);" /> days per week
      <p style="color:var(--text-dim);font-size:11px;margin-top:6px;">E.g. 5 for training: 5 of 7 days counts as 100%. Overrides "repeats every".</p>
    </div>
    <div class="field">
      <label>Auto-track (optional)</label>
      <select id="autoTrackSource" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);">
        <option value="">Manual only</option>
        <option value="workout">Workout or run logged</option>
        <option value="journal">Journal entry written</option>
        <option value="usage" ${!usageAvailable ? 'disabled' : ''}>App usage${!usageAvailable ? ' (not available)' : ''}</option>
        <option value="health" ${!healthAvailable ? 'disabled' : ''}>Health Connect${!healthAvailable ? ' (not available)' : ''}</option>
      </select>
      ${!usageAvailable && !healthAvailable ? `<p style="color:var(--text-faint);font-size:11px;margin-top:6px;">App usage and Health Connect need their plugin installed - this build doesn't have either, so those two stay manual. Workout/run and journal auto-tracking work regardless, no plugin needed.</p>` : ''}
      <div id="autoTrackFields" style="margin-top:10px;"></div>
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Create'}</button>
    </div>
    ${isEdit ? `${delBtn('Delete', 'id="delBtn" style="margin-top:14px;"', { block: true })}` : ''}
  `);

  const fieldsEl = root.querySelector('#autoTrackFields');
  const sourceSelect = root.querySelector('#autoTrackSource');

  async function renderAutoTrackFields(source) {
    if (source === 'usage') {
      fieldsEl.innerHTML = `<p style="color:var(--text-dim);font-size:12px;">Loading installed apps...</p>`;
      const apps = await UsageStatsRepo.listInstalledApps();
      const pkgs = (pendingAutoTrack && pendingAutoTrack.source === 'usage') ? pendingAutoTrack.packages : [];
      const comparison = (pendingAutoTrack && pendingAutoTrack.source === 'usage') ? pendingAutoTrack.comparison : 'under';
      const threshold = (pendingAutoTrack && pendingAutoTrack.source === 'usage') ? pendingAutoTrack.thresholdMinutes : 120;
      fieldsEl.innerHTML = `
        <label style="font-size:12px;color:var(--text-dim);">Which app(s)? Leave all unchecked for overall screen time.</label>
        <input type="text" id="appSearchInput" placeholder="Search apps..." style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:6px 8px;color:var(--text);margin:6px 0 4px;" />
        <div id="appCheckboxList" style="max-height:220px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px;margin-bottom:6px;">
          ${apps.length ? apps.map(a => `<label class="appRow" data-appname="${esc(a.appName.toLowerCase())}" style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:13px;"><input type="checkbox" class="appCheckbox" value="${esc(a.packageName)}" ${pkgs.includes(a.packageName) ? 'checked' : ''}/> ${esc(a.appName)}</label>`).join('') : `<p style="color:var(--text-faint);font-size:12px;">No recently-used apps found - open the app you want to connect at least once, then come back here.</p>`}
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <select id="autoTrackComparison" style="background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:6px 8px;color:var(--text);">
            <option value="under" ${comparison === 'under' ? 'selected' : ''}>Stay under</option>
            <option value="over" ${comparison === 'over' ? 'selected' : ''}>Reach at least</option>
          </select>
          <input type="number" id="autoTrackThreshold" value="${threshold}" style="width:80px;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:6px 8px;color:var(--text);" /> minutes
        </div>
      `;
      const searchInput = fieldsEl.querySelector('#appSearchInput');
      searchInput.oninput = () => {
        const query = searchInput.value.trim().toLowerCase();
        fieldsEl.querySelectorAll('.appRow').forEach(row => {
          // hidden via display, never removed from the DOM, so a checked box already ticked
          // before typing a search stays checked even while its row is filtered out of view
          row.style.display = row.dataset.appname.includes(query) ? 'flex' : 'none';
        });
      };
    } else if (source === 'health') {
      const dataType = (pendingAutoTrack && pendingAutoTrack.source === 'health') ? pendingAutoTrack.dataType : 'steps';
      const comparison = (pendingAutoTrack && pendingAutoTrack.source === 'health') ? pendingAutoTrack.comparison : 'atLeast';
      const threshold = (pendingAutoTrack && pendingAutoTrack.source === 'health') ? pendingAutoTrack.thresholdValue : 10000;
      fieldsEl.innerHTML = `
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <select id="autoTrackDataType" style="background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:6px 8px;color:var(--text);">
            <option value="steps" ${dataType === 'steps' ? 'selected' : ''}>Steps</option>
            <option value="sleep" ${dataType === 'sleep' ? 'selected' : ''}>Sleep (minutes)</option>
            <option value="hydration" ${dataType === 'hydration' ? 'selected' : ''}>Hydration (ml)</option>
            <option value="mindfulness" ${dataType === 'mindfulness' ? 'selected' : ''}>Mindfulness (minutes)</option>
          </select>
          <select id="autoTrackComparison" style="background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:6px 8px;color:var(--text);">
            <option value="atLeast" ${comparison === 'atLeast' ? 'selected' : ''}>At least</option>
            <option value="atMost" ${comparison === 'atMost' ? 'selected' : ''}>At most</option>
          </select>
          <input type="number" id="autoTrackThreshold" value="${threshold}" style="width:90px;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:6px 8px;color:var(--text);" />
        </div>
      `;
    } else if (source === 'workout') {
      fieldsEl.innerHTML = `<p style="color:var(--text-dim);font-size:12px;">Ticks itself the moment any workout or run is logged today.</p>`;
    } else if (source === 'journal') {
      fieldsEl.innerHTML = `<p style="color:var(--text-dim);font-size:12px;">Ticks itself the moment a journal entry exists for today.</p>`;
    } else {
      fieldsEl.innerHTML = '';
    }
  }

  function readPendingAutoTrackFromFields(source) {
    if (source === 'usage') {
      const packages = [...fieldsEl.querySelectorAll('.appCheckbox:checked')].map(c => c.value);
      const comparison = fieldsEl.querySelector('#autoTrackComparison').value;
      const thresholdMinutes = parseInt(fieldsEl.querySelector('#autoTrackThreshold').value, 10) || 0;
      return { source: 'usage', packages, comparison, thresholdMinutes };
    }
    if (source === 'health') {
      const dataType = fieldsEl.querySelector('#autoTrackDataType').value;
      const comparison = fieldsEl.querySelector('#autoTrackComparison').value;
      const thresholdValue = parseInt(fieldsEl.querySelector('#autoTrackThreshold').value, 10) || 0;
      return { source: 'health', dataType, comparison, thresholdValue };
    }
    if (source === 'workout') return { source: 'workout' };
    if (source === 'journal') return { source: 'journal' };
    return null;
  }

  if (pendingAutoTrack) sourceSelect.value = pendingAutoTrack.source;
  renderAutoTrackFields(sourceSelect.value);
  sourceSelect.onchange = () => renderAutoTrackFields(sourceSelect.value);

  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const name = root.querySelector('#habitName').value.trim();
    if (!name) { toast('Give the habit a name'); return; }
    const intervalVal = root.querySelector('#habitInterval').value;
    const weeklyVal = parseInt(root.querySelector('#habitWeekly').value, 10);
    const weeklyTarget = weeklyVal >= 1 && weeklyVal <= 6 ? weeklyVal : null;
    const intervalDays = intervalVal && !weeklyTarget ? parseInt(intervalVal, 10) : null;
    const autoTrack = readPendingAutoTrackFromFields(sourceSelect.value);
    const patch = { name, intervalDays: intervalDays && intervalDays > 1 ? intervalDays : null, weeklyTarget, autoTrack };
    if (isEdit) HabitRepo.updateHabit(habit.id, patch);
    else {
      const created = HabitRepo.createHabit(name, intervalDays);
      if (autoTrack) HabitRepo.updateHabit(created.id, { autoTrack });
      if (weeklyTarget) HabitRepo.updateHabit(created.id, { weeklyTarget });
    }
    closeModal(); requestRender();
  };
  if (isEdit) {
    root.querySelector('#delBtn').onclick = async () => {
      const ok = await confirmModal('Delete habit', `Delete "${habit.name}"? Its logged history goes with it.`, 'Delete');
      if (ok) { HabitRepo.deleteHabit(habit.id); closeModal(); requestRender(); toast('Habit deleted'); }
    };
  }
}

export function openLogForDateModal(initialDate) {
  const startDate = initialDate || todayStr();
  const root = openModal(`
    <h2>Log Habits</h2>
    <div class="field"><label>Date</label><input type="date" id="logDate" value="${startDate}" /></div>
    <div id="habitCheckList" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"></div>
    <div class="modal-actions">
      <button class="btn secondary" id="closeBtn">Done</button>
    </div>
  `);
  const list = root.querySelector('#habitCheckList');
  const habits = HabitRepo.listHabits();
  function dueStatusLabel(habit, dateStr) {
    if (!habit.intervalDays || habit.intervalDays <= 1) return '';
    const status = HabitRepo.habitDueStatus(habit.id, dateStr);
    return status.dueToday ? 'Take today' : `Next in ${status.daysUntilDue}d`;
  }
  function renderList(dateStr) {
    list.innerHTML = habits.map(h => {
      const done = HabitRepo.isHabitDoneOnDate(h.id, dateStr);
      const label = dueStatusLabel(h, dateStr);
      return `
      <div class="habit-toggle-cell" data-habit="${h.id}" style="display:flex;align-items:center;gap:8px;background:var(--surface-2);border-radius:10px;padding:9px 10px;cursor:pointer;">
        <svg width="20" height="20" viewBox="0 0 20 20" style="flex-shrink:0;">
          ${done
            ? `<rect width="20" height="20" rx="4" fill="var(--habit)"/><path d="M5 10l3 3L15 6" stroke="var(--surface-1)" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
            : `<rect x="1" y="1" width="18" height="18" rx="4" fill="none" stroke="var(--border)" stroke-width="1.5"/>`}
        </svg>
        <div style="min-width:0;">
          <div style="font-size:13px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(h.name)}</div>
          ${label ? `<div style="font-size:10px;color:var(--text-dim);">${label}</div>` : ''}
        </div>
      </div>`;
    }).join('');
    list.querySelectorAll('[data-habit]').forEach(row => {
      row.addEventListener('click', () => {
        HabitRepo.toggleHabitLog(row.dataset.habit, dateStr);
        renderList(dateStr);
      });
    });
  }
  renderList(startDate);
  root.querySelector('#logDate').addEventListener('change', (e) => renderList(e.target.value));
  root.querySelector('#closeBtn').onclick = () => { closeModal(); requestRender(); };
}

/** The color of the current week in the 5-color habit cycle (same cycle as the Habits grid),
 *  so Today's habit checkboxes match the week band you see on the Habits screen. */
export function currentWeekColorVar() {
  const idx = ((weekIndexInMonth(mondayOf(todayStr())) % 5) + 5) % 5;
  return `var(--${WEEK_COLORS[idx]})`;
}

/** The habit week color for any date (same 5-color cycle as the Habits grid). */
export function weekColorVarFor(dateStr) {
  const idx = ((weekIndexInMonth(mondayOf(dateStr)) % 5) + 5) % 5;
  return `var(--${WEEK_COLORS[idx]})`;
}
