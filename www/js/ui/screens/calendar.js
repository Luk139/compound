/**
 * screens/calendar.js
 * ------------------------------------------------------------------
 * The month grid (with a dot per logged session/run), the day-pick
 * screen for a date with multiple entries, and the read-only
 * session-detail view for a completed workout log. `calMonth` (which
 * month is currently displayed) lives only here - nothing outside
 * this file needs to know what month the calendar happens to be on.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, colorChipClass, toast, confirmModal, setTopbar, formatDateLong, formatSet, MONTH_NAMES } from '../helpers.js';
import { push, pop, popToRoot } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as SessionRepo from '../../data/sessionRepository.js';
import * as RunRepo from '../../data/runRepository.js';
import * as HabitRepo from '../../data/habitRepository.js';
import { openLogForDateModal, weekColorVarFor, habitCircle } from './habits.js';
import { todayStr } from '../../data/storage.js';

const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function dateStr(y, m, d) { return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }

let calMonth = startOfMonth(new Date());
let selectedDate = null; // the day whose entries show below the grid (defaults to today)

export function renderCalendarRoot() {
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  setTopbar({ title: 'Calendar' });
  const first = new Date(y, m, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday-first
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const todayS = todayStr();
  if (!selectedDate) selectedDate = todayS;

  let cells = '';
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = dateStr(y, m, d);
    const sessions = SessionRepo.sessionsByDate(ds);
    const runs = RunRepo.runsByDate(ds);
    const hasHabit = HabitRepo.anyHabitLoggedOnDate(ds);
    const total = sessions.length + runs.length;
    const isToday = ds === todayS;
    const classes = ['cal-day'];
    if (isToday) classes.push('today');
    if (ds === selectedDate) classes.push('selected');
    if (total || hasHabit) classes.push('has-session');
    const dots = [...sessions.map(s => `<span class="cal-dot ${colorChipClass(s.color)}"></span>`), ...runs.map(() => '<span class="cal-dot c-green"></span>'), ...(hasHabit ? [`<span class="cal-dot" style="background:${weekColorVarFor(ds)}"></span>`] : [])]
      .slice(0, 3).join('');
    // the 1st of the month is placed directly into its correct weekday column via
    // grid-column-start, instead of padding earlier columns with empty placeholder cells -
    // mixing zero-content, border-less cells into the same row as the aspect-ratio-sized day
    // squares was breaking the grid's row-height calculation, leaving a large gap before row 2
    const gridStyle = d === 1 && startOffset > 0 ? ` style="grid-column-start:${startOffset + 1};"` : '';
    cells += `<div class="${classes.join(' ')}"${gridStyle} data-date="${ds}">${d}${dots ? `<div class="cal-dots">${dots}</div>` : ''}</div>`;
  }

  $app.innerHTML = `
    <div class="cal-nav">
      <button class="icon-btn ghost" id="prevMonth">${icon('back')}</button>
      <h2>${MONTH_NAMES[m]} ${y}</h2>
      <button class="icon-btn ghost" id="nextMonth">${icon('back', 'flip')}</button>
    </div>
    <div class="g-card cal-card">
      <div class="cal-grid">
        ${DOW.map(d => `<div class="cal-dow">${d}</div>`).join('')}
        ${cells}
      </div>
      <div class="cal-legend"><span><i class="c-multi"></i>Workouts &amp; runs</span><span><i style="background:${weekColorVarFor(todayS)}"></i>Habits</span></div>
    </div>
    <div id="dayPanel">${dayPanelHtml(selectedDate)}</div>
  `;
  $app.querySelector('#nextMonth svg').style.transform = 'rotate(180deg)';
  $app.querySelectorAll('[data-date]').forEach(el => el.addEventListener('click', () => {
    selectedDate = el.dataset.date;
    requestRender();
  }));
  // Jumping to another month keeps the selection only if it's in that month; otherwise pick the 1st (or today).
  document.getElementById('prevMonth').onclick = () => { calMonth = new Date(y, m - 1, 1); selectedDate = monthDefault(calMonth); requestRender(); };
  document.getElementById('nextMonth').onclick = () => { calMonth = new Date(y, m + 1, 1); selectedDate = monthDefault(calMonth); requestRender(); };
  wireDayPanel(selectedDate);
}

function monthDefault(monthDate) {
  const t = todayStr();
  const prefix = monthDate.getFullYear() + '-' + String(monthDate.getMonth() + 1).padStart(2, '0');
  return t.startsWith(prefix) ? t : prefix + '-01';
}

/** Everything logged on one day, shown right under the month grid. */
function dayPanelHtml(date) {
  const sessions = SessionRepo.sessionsByDate(date);
  const runs = RunRepo.runsByDate(date);
  const habits = HabitRepo.listHabits();
  const isFuture = date > todayStr();
  const wk = weekColorVarFor(date);

  const tile = (color, path) => `<span class="td-tile sm" style="background:${color}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg></span>`;
  const sessionRows = sessions.map(s => {
    const sets = s.entries.reduce((n, e) => n + e.sets.length, 0);
    const lines = s.entries.filter(e => e.sets.length).map(e => `<div class="day-ex"><span>${esc(e.exerciseName)}</span><span class="day-ex-sets">${e.sets.map(formatSet).join(', ')}</span></div>`).join('');
    return `<div class="g-row tap cal-entry" data-s="${s.id}">${tile(`var(--${s.color || 'rust'})`, '<path d="M2.5 12h2M19.5 12h2M6 12h12M6 8v8M18 8v8"/>')}<span class="g-grow">${esc(s.workoutName)}<small class="g-sub">${s.entries.length} exercise${s.entries.length === 1 ? '' : 's'} · ${sets} set${sets === 1 ? '' : 's'}${s.rpe != null ? ` · RPE ${s.rpe}` : ''}</small>${lines ? `<div class="day-ex-list">${lines}</div>` : ''}</span><span class="g-chev">›</span></div>`;
  }).join('');
  const runRows = runs.map(r => `<div class="g-row tap cal-entry" data-r="${r.id}">${tile('var(--green)', '<path d="M2 13h3l2-6 3 11 2.5-9 2 4H22"/>')}<span class="g-grow">${esc(r.distance)} km${r.pace ? ` · ${esc(r.pace)} /km` : ''}<small class="g-sub">${[r.structure, r.notes].filter(Boolean).map(esc).join(' · ') || 'Run'}</small></span><span class="g-chev">›</span></div>`).join('');

  const habitRows = habits.map(h => {
    const done = HabitRepo.isHabitDoneOnDate(h.id, date);
    const rest = !done && HabitRepo.isRestDay(h, date);
    const due = HabitRepo.habitDueStatus(h.id, date).dueToday || done;
    return `<div class="g-row${isFuture ? '' : ' tap'}" data-h="${h.id}">${habitCircle(rest ? 'rest' : isFuture ? 'fut' : done ? 'done' : due ? 'due' : 'nd')}<span class="g-grow${due ? '' : ' dim'}">${esc(h.name)}</span>${rest ? '<span class="g-val">rest day</span>' : !due ? '<span class="g-val">not due</span>' : ''}</div>`;
  }).join('');
  const dueHabits = habits.filter(h => HabitRepo.habitDueStatus(h.id, date).dueToday || HabitRepo.isHabitDoneOnDate(h.id, date));
  const doneHabits = dueHabits.filter(h => HabitRepo.isHabitDoneOnDate(h.id, date)).length;
  const nothing = !sessions.length && !runs.length;
  return `
    <div class="section-label" style="margin-top:28px;">${formatDateLong(date)}${date === todayStr() ? ' · Today' : ''}</div>
    <div class="g-card">${nothing ? `<div class="g-row"><span class="g-grow dim">${isFuture ? 'Nothing planned to show yet' : 'No workout or run logged'}</span></div>` : sessionRows + runRows}</div>
    ${habits.length ? `<div class="section-label">Habits · ${doneHabits} of ${dueHabits.length}</div><div class="g-card" style="--wk:${wk}">${habitRows}</div>` : ''}
  `;
}

function wireDayPanel(date) {
  $app.querySelectorAll('[data-s]').forEach(el => el.addEventListener('click', () => push({ type: 'sessionDetail', id: el.dataset.s, back: 'calendar' })));
  $app.querySelectorAll('[data-r]').forEach(el => el.addEventListener('click', () => push({ type: 'runDetail', id: el.dataset.r, back: 'calendar' })));
  if (date > todayStr()) return; // can't log the future
  $app.querySelectorAll('[data-h]').forEach(el => el.addEventListener('click', () => {
    HabitRepo.toggleHabitLog(el.dataset.h, date);
    requestRender();
  }));
}

export function renderDayPick(date) {
  setTopbar({ title: formatDateLong(date), back: pop });
  const sessions = SessionRepo.sessionsByDate(date);
  const runs = RunRepo.runsByDate(date);
  const habitIds = HabitRepo.habitsLoggedOnDate(date);
  const sessionCards = sessions.map(s => `
    <div class="card card-tap" data-s="${s.id}">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(s.workoutName)}</div>
          <div class="card-sub">${s.entries.length} exercise${s.entries.length === 1 ? '' : 's'}</div>
        </div>
        <span class="swatch ${colorChipClass(s.color)}" title="${s.color}"></span>
      </div>
    </div>`).join('');
  const runCards = runs.map(r => `
    <div class="card card-tap" data-r="${r.id}">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(r.distance)}&nbsp;km${r.pace ? ` &middot; ${esc(r.pace)}/km` : ''}</div>
          <div class="card-sub">${r.structure ? esc(r.structure) : 'Run'}</div>
        </div>
        <span class="chip c-green">Run</span>
      </div>
    </div>`).join('');
  const habitCard = habitIds.length ? `
    <div class="card card-tap" id="habitsCard">
      <div class="card-row">
        <div>
          <div class="card-title">Habits</div>
          <div class="card-sub">${habitIds.map(id => esc((HabitRepo.getHabit(id) || {}).name || '')).join(', ')}</div>
        </div>
        <span class="chip c-habit">${habitIds.length}</span>
      </div>
    </div>` : '';
  $app.innerHTML = `<div class="session-pick">${sessionCards}${runCards}${habitCard}</div>`;
  $app.querySelectorAll('[data-s]').forEach(el => el.addEventListener('click', () => push({ type: 'sessionDetail', id: el.dataset.s, back: 'dayPick' })));
  $app.querySelectorAll('[data-r]').forEach(el => el.addEventListener('click', () => push({ type: 'runDetail', id: el.dataset.r, back: 'dayPick' })));
  const habitsCardEl = document.getElementById('habitsCard');
  if (habitsCardEl) habitsCardEl.addEventListener('click', () => openLogForDateModal(date));
}

export function renderSessionDetail(id, backTo) {
  const s = SessionRepo.getSession(id);
  if (!s) { popToRoot(); return; }
  setTopbar({ title: s.workoutName, back: pop });
  const totalSets = s.entries.reduce((n, e) => n + e.sets.length, 0);
  $app.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-row">
        <div>
          <div class="card-sub">${formatDateLong(s.date)}</div>
          <div class="card-sub">${totalSets} sets logged${s.rpe != null ? ` · RPE ${s.rpe}` : ''}</div>
        </div>
        <span class="swatch ${colorChipClass(s.color)}" title="${s.color}"></span>
      </div>
    </div>
    ${s.entries.map(e => `
      <div class="sd-ex">
        <h3>${esc(e.exerciseName)}</h3>
        ${e.sets.map((set, i) => `
          <div class="sd-set">
            <span class="sd-idx">${i + 1}</span>
            <span>${formatSet(set)}</span>
            ${set.notes ? `<span class="sd-note">${esc(set.notes)}</span>` : ''}
          </div>`).join('')}
      </div>
    `).join('')}
    ${delBtn('Delete', 'id="delSessionBtn" style="margin-top:10px;"')}
  `;
  document.getElementById('delSessionBtn').onclick = async () => {
    const ok = await confirmModal('Delete log', 'Delete this workout log? This can\'t be undone.', 'Delete');
    if (ok) { SessionRepo.deleteSession(s.id); pop(); toast('Log deleted'); }
  };
}
