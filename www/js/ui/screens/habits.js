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
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, emptyState, largeTitle } from '../helpers.js';
import { pop } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as HabitRepo from '../../data/habitRepository.js';
import * as UsageStatsRepo from '../../data/usageStatsRepository.js';
import * as HealthConnectRepo from '../../data/healthConnectRepository.js';
import { todayStr, daysBetween } from '../../data/storage.js';

const WEEK_COLORS = ['wk1', 'wk2', 'wk3', 'wk4', 'wk5'];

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


const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function weekColorOf(dateStr) {
  const idx = ((weekIndexInMonth(mondayOf(dateStr)) % 5) + 5) % 5;
  return `var(--${WEEK_COLORS[idx]})`;
}
function isDueOn(h, ds) {
  return HabitRepo.habitDueStatus(h.id, ds).dueToday || HabitRepo.isHabitDoneOnDate(h.id, ds);
}
/** Share of the habits due on a day that got done (0..1), or null when nothing was due. */
function dayFraction(habits, ds) {
  const due = habits.filter(h => isDueOn(h, ds));
  if (!due.length) return null;
  return due.filter(h => HabitRepo.isHabitDoneOnDate(h.id, ds)).length / due.length;
}
/** The small grey line under a habit's name: how it's tracked / scheduled. */
function habitMeta(h) {
  const auto = h.autoTrack ? ({ health: 'Auto · Health', workout: 'Auto · workout', journal: 'Auto · journal' }[h.autoTrack.source] || 'Auto') : '';
  if (HabitRepo.isWeeklyHabit(h)) {
    const n = HabitRepo.weekDoneCount(h.id, todayStr());
    return `${Math.min(n, h.weeklyTarget)}/${h.weeklyTarget} this week${n >= h.weeklyTarget ? ' ✓' : ''}${auto ? ` · ${auto}` : ''}`;
  }
  if (auto) return auto === 'Auto · workout' ? 'Auto · workout logged' : auto;
  if (h.intervalDays && h.intervalDays > 1) {
    const st = HabitRepo.habitDueStatus(h.id, todayStr());
    return st.dueToday ? `Every ${h.intervalDays} days` : `Every ${h.intervalDays} days · in ${st.daysUntilDue}d`;
  }
  return '';
}
/** One habit circle: done (filled + check), due but open (ring), not due (dot), future (faint ring). */
export function habitCircle(state, extraAttrs = '') {
  if (state === 'done') return `<span class="hb-c on" ${extraAttrs}>${CHECK_SVG}</span>`;
  // rest day of a weekly habit: looks exactly like a "not due" day (the dot, like D3K2)
  if (state === 'rest') return `<span class="hb-c nd rest" ${extraAttrs} aria-label="Rest day"><i></i></span>`;
  if (state === 'nd') return `<span class="hb-c nd" ${extraAttrs}><i></i></span>`;
  if (state === 'fut') return `<span class="hb-c fut" ${extraAttrs}></span>`;
  return `<span class="hb-c due" ${extraAttrs}></span>`;
}
function ringSvg(fraction, color) {
  const r = 11, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="${r}" fill="none" stroke="${color}" stroke-opacity=".22" stroke-width="3.2"/>`
    + (fraction > 0 ? `<circle cx="14" cy="14" r="${r}" fill="none" stroke="${color}" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="${(c * fraction).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 14 14)"/>` : '')
    + `</svg>`;
}

export function renderHabitsRoot() {
  setTopbar({ title: 'Habits', action: () => openHabitFormModal(null) });
  const habits = HabitRepo.listHabits();
  if (!habits.length) {
    $app.innerHTML = largeTitle('Habits') + emptyState('No habits yet', 'Add something you want to track daily, like "10k steps" or "Read" - or set an interval for things like a supplement you only take every few days.');
    return;
  }
  const today = todayStr();
  if (!viewWeekStart) viewWeekStart = mondayOf(today);
  const isThisWeek = viewWeekStart === mondayOf(today);
  const weekColor = weekColorOf(viewWeekStart);
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(viewWeekStart, i));

  // --- summary numbers
  const dueToday = habits.filter(h => isDueOn(h, today));
  const doneToday = dueToday.filter(h => HabitRepo.isHabitDoneOnDate(h.id, today)).length;
  const avg = (dates) => {
    const f = dates.filter(ds => ds <= today).map(ds => dayFraction(habits, ds)).filter(x => x !== null);
    return f.length ? Math.round((f.reduce((a, b) => a + b, 0) / f.length) * 100) : 0;
  };
  const thisWeekPct = avg(Array.from({ length: 7 }, (_, i) => addDays(mondayOf(today), i)));
  const monthStart = new Date(viewWeekStart + 'T00:00:00'); monthStart.setDate(1);
  const monthName = monthStart.toLocaleString('en', { month: 'long' });
  const daysInMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
  const monthDates = Array.from({ length: daysInMonth }, (_, i) => formatLocalDate(new Date(monthStart.getFullYear(), monthStart.getMonth(), i + 1)));
  const monthPct = avg(monthDates);

  // --- week grid
  const head = weekDates.map((ds, i) => `<span class="${ds === today ? 'is-today' : ''}"><b>${DAY_LETTERS[i]}</b><em>${Number(ds.slice(8))}</em></span>`).join('');
  const rows = habits.map(h => {
    const cells = weekDates.map(ds => {
      const state = HabitRepo.isHabitDoneOnDate(h.id, ds) ? 'done' : HabitRepo.isRestDay(h, ds) ? 'rest' : ds > today ? 'fut' : !isDueOn(h, ds) ? 'nd' : 'due';
      return habitCircle(state, ds > today ? '' : `data-habitcell="${h.id}|${ds}"`);
    }).join('');
    const m = habitMeta(h);
    return `<div class="hb-row"><div class="hb-name" data-edit="${h.id}"><div>${esc(h.name)}</div>${m ? `<small>${esc(m)}</small>` : ''}</div><div class="hb-days">${cells}</div></div>`;
  }).join('');
  const pctRow = weekDates.map(ds => {
    if (ds > today) return '<span></span>';
    const f = dayFraction(habits, ds);
    return `<span>${f === null ? '' : Math.round(f * 100)}</span>`;
  }).join('');

  // --- month view: one ring per day, colored by that day's week
  const firstWeekday = (monthStart.getDay() + 6) % 7;
  let monthCells = '<span></span>'.repeat(firstWeekday);
  monthDates.forEach(ds => {
    const day = Number(ds.slice(8));
    if (ds > today) { monthCells += `<span class="hb-md fut"><em>${day}</em></span>`; return; }
    const f = dayFraction(habits, ds);
    monthCells += `<span class="hb-md${ds === today ? ' is-today' : ''}" data-week="${mondayOf(ds)}">${ringSvg(f || 0, weekColorOf(ds))}<em>${day}</em></span>`;
  });

  // --- consistency, best first
  const cons = habits.map(h => ({ h, score: habitConsistencyScore(h) })).sort((a, b) => b.score - a.score);
  const consRows = cons.map(({ h, score }) => {
    const color = score >= 90 ? 'var(--score-top)' : score >= 75 ? 'var(--score-good)' : score >= 50 ? 'var(--score-mid)' : 'var(--score-low)';
    return `<div class="hb-cons"><span class="hb-cons-name">${esc(h.name)}</span><span class="hb-bar"><b style="width:${score}%;background:${color}"></b></span><span class="hb-cons-val">${score}%</span></div>`;
  }).join('');

  const rangeLabel = formatWeekRange(weekDates[0], weekDates[6]).replace(' - ', ' – ');
  $app.innerHTML = `
    ${largeTitle('Habits')}
    <div class="g-card hb-stats">
      <div><small>Today</small><b>${doneToday} <span>of ${dueToday.length}</span></b></div>
      <div><small>This week</small><b>${thisWeekPct}%</b></div>
      <div><small>${esc(monthName)}</small><b>${monthPct}%</b></div>
    </div>

    <div class="g-label"><span class="hb-dot" style="background:${weekColor}"></span>${rangeLabel}${isThisWeek ? ' · This week' : ''}
      <span class="g-label-right"><button type="button" id="weekPrevBtn" aria-label="Previous week">‹</button><button type="button" id="weekNextBtn" aria-label="Next week" ${isThisWeek ? 'disabled' : ''}>›</button></span></div>
    <div class="g-card hb-grid" style="--wk:${weekColor}">
      <div class="hb-head"><div class="hb-name"></div><div class="hb-days">${head}</div></div>
      ${rows}
      <div class="hb-pct"><div class="hb-name">Done %</div><div class="hb-days">${pctRow}</div></div>
    </div>
    <div class="g-foot">Tap a circle to tick a day. Tap a habit's name to edit it.</div>

    <div class="g-label">${esc(monthName)}</div>
    <div class="g-card hb-month"><div class="hb-mh">${DAY_LETTERS.map(l => `<span>${l}</span>`).join('')}</div><div class="hb-mg">${monthCells}</div></div>
    <div class="g-foot">Each ring shows how much of that day got done. Tap a day to jump to its week.</div>

    <div class="g-label">Consistency · last 60 days</div>
    <div class="g-card">${consRows}</div>

    <div class="g-card g-actions" style="margin-top:28px">
      <button type="button" class="g-action" id="logOtherDateBtn">Log a past day</button>
      <button type="button" class="g-action" id="newHabitBtn">New habit</button>
    </div>
  `;

  $app.querySelectorAll('[data-habitcell]').forEach(cell => {
    const [habitId, ds] = cell.dataset.habitcell.split('|');
    cell.addEventListener('click', () => { HabitRepo.toggleHabitLog(habitId, ds); requestRender(); });
  });
  $app.querySelectorAll('[data-edit]').forEach(el => el.addEventListener('click', () => openHabitFormModal(HabitRepo.getHabit(el.dataset.edit))));
  $app.querySelectorAll('.hb-md[data-week]').forEach(el => el.addEventListener('click', () => {
    viewWeekStart = el.dataset.week; requestRender();
    $app.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  document.getElementById('weekPrevBtn').onclick = () => { viewWeekStart = addDays(viewWeekStart, -7); requestRender(); };
  document.getElementById('weekNextBtn').onclick = () => {
    if (viewWeekStart >= mondayOf(todayStr())) return;
    viewWeekStart = addDays(viewWeekStart, 7); requestRender();
  };
  document.getElementById('logOtherDateBtn').onclick = () => openLogForDateModal();
  document.getElementById('newHabitBtn').onclick = () => openHabitFormModal(null);
}

export function openHabitFormModal(habit) {
  const isEdit = !!habit;
  let pendingAutoTrack = isEdit ? (habit.autoTrack || null) : null;
  const usageAvailable = UsageStatsRepo.isAvailable();
  const healthAvailable = HealthConnectRepo.isAvailable();
  const root = openModal(`
    <h2>${isEdit ? 'Edit Habit' : 'New Habit'}</h2>
    <div class="field"><label>Name</label><input type="text" id="habitName" placeholder="e.g. 10k steps" value="${isEdit ? esc(habit.name) : ''}" /></div>
    <div class="field"><label>Repeat</label>
      <div class="g-seg" id="repeatSeg">
        <button type="button" data-mode="daily">Daily</button>
        <button type="button" data-mode="interval">Every few days</button>
        <button type="button" data-mode="weekly">Per week</button>
      </div>
      <div class="hf-step" id="repeatInterval"><span>Every</span><input type="number" inputmode="numeric" id="habitInterval" min="2" value="${isEdit && habit.intervalDays ? habit.intervalDays : 3}" /><span>days</span>
        <span class="hf-stepper"><button type="button" data-step="habitInterval|-1">−</button><button type="button" data-step="habitInterval|1">+</button></span></div>
      <div class="hf-step" id="repeatWeekly"><input type="number" inputmode="numeric" id="habitWeekly" min="1" max="6" value="${isEdit && habit.weeklyTarget ? habit.weeklyTarget : 5}" /><span>days per week</span>
        <span class="hf-stepper"><button type="button" data-step="habitWeekly|-1">−</button><button type="button" data-step="habitWeekly|1">+</button></span></div>
      <p class="hf-hint" id="repeatHint"></p>
    </div>
    <div class="field">
      <label>Auto-track (optional)</label>
      <select id="autoTrackSource" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);">
        <option value="">Manual only</option>
        <option value="workout">Workout or run logged</option>
        <option value="journal">Journal entry written</option>
        <option value="usage" ${!usageAvailable ? 'disabled' : ''}>App usage${!usageAvailable ? ' (not available)' : ''}</option>
        <option value="health" ${!healthAvailable ? 'disabled' : ''}>${document.documentElement.classList.contains('ios') ? 'Apple Health' : 'Health Connect'}${!healthAvailable ? ' (not available)' : ''}</option>
      </select>
      ${!usageAvailable && !healthAvailable ? `<p style="color:var(--text-faint);font-size:11px;margin-top:6px;">${document.documentElement.classList.contains('ios') ? 'Apple Health is not connected in this build yet, so steps stay manual for now.' : 'App usage and Health Connect need their plugin installed, so those two stay manual.'} Workout, run and journal auto-tracking work regardless.</p>` : ''}
      <div id="autoTrackFields" style="margin-top:10px;"></div>
    </div>
    <div class="hf-private"><div class="hf-private-txt"><b>Private habit</b><small>Hidden everywhere while "Hide private habits" is on in Settings</small></div><input type="checkbox" class="g-sw" id="habitPrivate" aria-label="Private habit" ${isEdit && habit.private ? 'checked' : ''} /></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Create'}</button>
    </div>
    ${isEdit ? `${delBtn('Delete', 'id="delBtn" style="margin-top:14px;"', { block: true })}` : ''}
  `);

  // Repeat: Daily / Every few days / Per week (one at a time)
  let repeatMode = isEdit && habit.weeklyTarget ? 'weekly' : isEdit && habit.intervalDays > 1 ? 'interval' : 'daily';
  const HINTS = {
    daily: 'Due every day.',
    interval: 'For things like a supplement: due again that many days after you last ticked it.',
    weekly: 'E.g. 5 for training: 5 of 7 days counts as 100%.',
  };
  function showRepeat() {
    root.querySelectorAll('#repeatSeg [data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === repeatMode));
    root.querySelector('#repeatInterval').hidden = repeatMode !== 'interval';
    root.querySelector('#repeatWeekly').hidden = repeatMode !== 'weekly';
    root.querySelector('#repeatHint').textContent = HINTS[repeatMode];
  }
  root.querySelectorAll('#repeatSeg [data-mode]').forEach(b => b.addEventListener('click', () => { repeatMode = b.dataset.mode; showRepeat(); }));
  root.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => {
    const [id, d] = b.dataset.step.split('|');
    const inp = root.querySelector('#' + id);
    const min = Number(inp.min) || 1, max = Number(inp.max) || 99;
    inp.value = Math.min(max, Math.max(min, (parseInt(inp.value, 10) || min) + Number(d)));
  }));
  showRepeat();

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
    const intervalVal = repeatMode === 'interval' ? root.querySelector('#habitInterval').value : '';
    const weeklyVal = repeatMode === 'weekly' ? parseInt(root.querySelector('#habitWeekly').value, 10) : NaN;
    const weeklyTarget = weeklyVal >= 1 && weeklyVal <= 6 ? weeklyVal : null;
    const intervalDays = intervalVal && !weeklyTarget ? parseInt(intervalVal, 10) : null;
    const autoTrack = readPendingAutoTrackFromFields(sourceSelect.value);
    const isPrivate = root.querySelector('#habitPrivate').checked;
    const patch = { name, intervalDays: intervalDays && intervalDays > 1 ? intervalDays : null, weeklyTarget, autoTrack, private: isPrivate || undefined };
    if (isEdit) HabitRepo.updateHabit(habit.id, patch);
    else {
      const created = HabitRepo.createHabit(name, intervalDays);
      if (autoTrack) HabitRepo.updateHabit(created.id, { autoTrack });
      if (weeklyTarget) HabitRepo.updateHabit(created.id, { weeklyTarget });
      if (isPrivate) HabitRepo.updateHabit(created.id, { private: true });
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
    <div class="sheet-head"><span></span><h2>Log a past day</h2><button type="button" class="sheet-btn strong" id="closeBtn">Done</button></div>
    <div class="g-card in-sheet"><label class="g-row"><span>Date</span><input type="date" id="logDate" value="${startDate}" max="${todayStr()}" /></label></div>
    <div class="g-label" id="logCount"></div>
    <div class="g-card in-sheet" id="habitCheckList"></div>
  `);
  const list = root.querySelector('#habitCheckList');
  const habits = HabitRepo.listHabits();
  function renderList(dateStr) {
    root.querySelector('.modal-sheet').style.setProperty('--wk', weekColorOf(dateStr));
    const due = habits.filter(h => isDueOn(h, dateStr));
    root.querySelector('#logCount').textContent = `Habits · ${due.filter(h => HabitRepo.isHabitDoneOnDate(h.id, dateStr)).length} of ${due.length}`;
    list.innerHTML = habits.map(h => {
      const done = HabitRepo.isHabitDoneOnDate(h.id, dateStr);
      const state = done ? 'done' : HabitRepo.isRestDay(h, dateStr) ? 'rest' : isDueOn(h, dateStr) ? 'due' : 'nd';
      const right = h.autoTrack ? 'Auto' : h.weeklyTarget ? `${h.weeklyTarget}× per week` : (h.intervalDays > 1 ? `Every ${h.intervalDays} days` : '');
      return `<div class="g-row tap" data-habit="${h.id}">${habitCircle(state)}<span class="g-grow${state === 'nd' || state === 'rest' ? ' dim' : ''}">${esc(h.name)}</span>${right ? `<span class="g-val">${right}</span>` : ''}</div>`;
    }).join('');
    list.querySelectorAll('[data-habit]').forEach(row => row.addEventListener('click', () => {
      HabitRepo.toggleHabitLog(row.dataset.habit, dateStr);
      renderList(dateStr);
    }));
  }
  renderList(startDate);
  root.querySelector('#logDate').addEventListener('change', (e) => { if (e.target.value) renderList(e.target.value); });
  root.querySelector('#closeBtn').onclick = () => { closeModal(); requestRender(); };
}

/** The color of the current week in the 5-color habit cycle (same cycle as the Habits grid),
 *  so Today's habit checkboxes match the week band you see on the Habits screen. */
export function currentWeekColorVar() {
  return weekColorOf(todayStr());
}

/** The habit week color for any date (same 5-color cycle as the Habits grid). */
export function weekColorVarFor(dateStr) {
  const idx = ((weekIndexInMonth(mondayOf(dateStr)) % 5) + 5) % 5;
  return `var(--${WEEK_COLORS[idx]})`;
}
