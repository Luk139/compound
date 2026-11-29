/**
 * todaysWorkout.js (ui/screens)
 * ------------------------------------------------------------------
 * The screen behind the bottom bar's "Today" tab - a daily dashboard,
 * not just a workout suggestion: today's workout, today's habits
 * (checkable right here), today's food, and an at-a-glance
 * completion summary combining all three. "See full X" links go to
 * the deeper screens (full habit grid, full food log) for anything
 * this quick view doesn't cover - editing intervals, browsing past
 * days, macros, etc.
 * ------------------------------------------------------------------
 */

import { currentWeekColorVar } from './habits.js';
import { $app } from '../dom.js';
import { icon, esc, setTopbar, emptyState, confirmModal, toast } from '../helpers.js';
import { switchTab, push } from '../../state/navigation.js';
import * as ProgramRepo from '../../data/programRepository.js';
import { requestRender } from '../../state/renderBus.js';
import { todayStr } from '../../data/storage.js';
import { computeTodaysWorkout } from '../../data/todaysWorkout.js';
import * as HabitRepo from '../../data/habitRepository.js';
import * as FoodNoteRepo from '../../data/foodNoteRepository.js';
import * as SessionRepo from '../../data/sessionRepository.js';
import * as RunRepo from '../../data/runRepository.js';
import { startWorkout, workoutProgress } from './track.js';
import { trackStateBox } from '../../state/trackState.js';
import { startRunTemplate } from './runs.js';
import { openFoodNoteModal } from './food.js';

function workoutLoggedToday() {
  const today = todayStr();
  return SessionRepo.listSessions().some(s => s.date === today) || RunRepo.listRuns().some(r => r.date === today);
}

export function renderTodaysWorkout() {
  setTopbar({ title: 'Today' });
  const today = todayStr();
  const result = computeTodaysWorkout();
  const habits = HabitRepo.listHabits();
  // A habit that isn't due today (an interval habit mid-cycle, like a supplement taken every
  // 5 days) shouldn't count against the day's completion, or look like a missed daily habit -
  // matches the same habitDueStatus()-based filtering already used on the full Habits screen.
  const dueHabits = habits.filter(h => !h.intervalDays || HabitRepo.habitDueStatus(h.id, today).dueToday);
  const habitsDoneToday = dueHabits.filter(h => HabitRepo.isHabitDoneOnDate(h.id, today)).length;
  const foodNotesToday = FoodNoteRepo.foodNotesByDate(today);
  const workoutDone = workoutLoggedToday();

  const doneCount = (workoutDone ? 1 : 0) + habitsDoneToday + (foodNotesToday.length ? 1 : 0);
  const totalCount = 1 + dueHabits.length + 1;
  const summaryLabel = doneCount === totalCount ? "Today's all done" : doneCount === 0 ? 'Nothing logged yet today' : 'Solid start today';
  const summaryDetail = [
    workoutDone ? 'Workout logged' : 'No workout yet',
    dueHabits.length ? `${habitsDoneToday}/${dueHabits.length} habits` : null,
    foodNotesToday.length ? 'Food logged' : 'No food logged',
  ].filter(Boolean).join(' - ');

  const habitsLabel = dueHabits.length ? `Habits · ${habitsDoneToday} of ${dueHabits.length}` : 'Habits';
  $app.innerHTML = `
    ${renderCompletionCard(doneCount, totalCount, today, {
      workout: workoutDone, habitsDone: habitsDoneToday, habitsDue: dueHabits.length, food: foodNotesToday.length,
    })}
    ${renderWorkoutSection(result)}
    <div class="section-label">${habitsLabel}</div>
    ${renderHabitsSection(habits, today)}
    <div class="section-label">Food</div>
    ${renderFoodSection(foodNotesToday)}
  `;

  wireWorkoutSection();
  wireHabitsSection(today);
  wireFoodSection();
}

function renderCompletionCard(done, total, today, st) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const r = 19, c = 2 * Math.PI * r, dash = (pct / 100) * c;
  const d = new Date(today + 'T00:00:00');
  const dateLabel = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  return `
    <div class="tw-hero">
      <svg class="tw-ring" width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
        <circle cx="23" cy="23" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="5"/>
        <circle cx="23" cy="23" r="${r}" fill="none" stroke="var(--habit)" stroke-width="5" stroke-linecap="round"
          stroke-dasharray="${dash.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 23 23)" ${pct === 0 ? 'opacity="0"' : ''}/>
      </svg>
      <div>
        <div class="tw-pct">${pct}%</div>
        <div class="card-sub tw-date">${done} of ${total} done · ${dateLabel}</div>
      </div>
    </div>
    <div class="tw-stats">
      <div class="tw-stat"><span>Workout</span><b>${st.workout ? '<i class="tw-ok">✓</i>' : '0<em>/1</em>'}</b></div>
      <div class="tw-stat"><span>Habits</span><b>${st.habitsDone}<em>/${st.habitsDue}</em></b></div>
      <div class="tw-stat"><span>Food</span><b>${st.food ? '<i class="tw-ok">✓</i>' : '<em>none</em>'}</b></div>
    </div>
  `;
}

function workoutLinks(program, week) {
  return `
    <div class="tw-links">
      <button type="button" class="tw-link" id="freeTrainingBtn">Free training</button>
      ${program ? `<button type="button" class="tw-link" id="skipWeekBtn" data-program="${program.id}" data-week="${week.id}">Skip week</button>` : ''}
    </div>`;
}

function renderWorkoutSection(result) {
  if (result.source === 'none') {
    return `<div class="section-label">Workout</div>
      <div class="card"><div class="card-title">No program or plan pinned</div>
      <div class="card-sub">Pin one from its page and Today shows what's next.</div></div>` + workoutLinks(null);
  }
  if (result.source === 'program-finished') {
    return `<div class="section-label">${esc(result.program.name)}</div>
      <div class="card tw-next">
        <div class="tw-next-main"><div><div class="tw-next-title">Program finished</div><div class="card-sub">Every week is done or skipped.</div></div>
        <button class="tw-start" id="openPinnedProgramBtn" data-id="${result.program.id}">Open</button></div>
      </div>` + workoutLinks(null);
  }
  if (result.source === 'program') {
    const { program, week, weekIndex, weekCount, item, allDone, daily, weekProgress, daysProgress } = result;
    const pct = daily
      ? Math.round((daysProgress.done / daysProgress.total) * 100)
      : (weekProgress.totalCount ? Math.round((weekProgress.doneCount / weekProgress.totalCount) * 100) : 0);
    const progressText = daily ? `${daysProgress.done} of ${daysProgress.total} days` : `${weekProgress.doneCount} of ${weekProgress.totalCount} this week`;
    const label = allDone ? `Done for today · ${esc(week.label)}` : `Up next · ${esc(week.label)}`;
    return `
      <div class="section-label">${label}</div>
      <div class="card tw-next">
        ${allDone ? `<div class="tw-next-main"><div><div class="tw-next-title">Nice work</div><div class="card-sub">Everything for today is logged.</div></div></div>` : renderSuggestion(item)}
        <div class="tw-prog">
          <div class="tw-prog-row"><span>${esc(program.name)}</span><span>${progressText} · week ${weekIndex + 1}/${weekCount}</span></div>
          <div class="progress-bar"><div class="progress-bar-fill" style="width:${pct}%;"></div></div>
        </div>
      </div>
      ${workoutLinks(program, week)}
    `;
  }
  return `
    <div class="section-label">${result.allDone ? 'Done for today' : 'Up next'} · ${esc(result.plan.name)}</div>
    <div class="card tw-next">
      ${result.allDone ? `<div class="tw-next-main"><div><div class="tw-next-title">Nice work</div><div class="card-sub">Everything for today is logged.</div></div></div>` : renderSuggestion(result.item)}
    </div>
    ${workoutLinks(null)}
  `;
}

/** "Continue (3/12 sets)" when this exact workout is already being logged, otherwise "Start". */
function startLabel(item) {
  const running = trackStateBox.current;
  if (item.type !== 'workout' || !running || running.workoutId !== item.data.id) return 'Start';
  const p = workoutProgress();
  return `Continue (${p.filled}/${p.total} sets)`;
}

function renderSuggestion(item) {
  if (!item) return `<div class="tw-next-main"><div><div class="tw-next-title">Nothing to suggest</div><div class="card-sub">This plan has no workouts or runs yet.</div></div></div>`;
  const label = item.type === 'workout' ? `${item.data.exerciseIds.length} exercise${item.data.exerciseIds.length === 1 ? '' : 's'}` : (item.data.goal || 'Run');
  return `
    <div class="tw-next-main">
      <div style="min-width:0;">
        <div class="tw-next-title">${esc(item.data.name)}</div>
        <div class="card-sub">${esc(label)}</div>
      </div>
      <button class="tw-start" id="startSuggestionBtn" data-type="${item.type}" data-id="${item.data.id}">${startLabel(item)}</button>
    </div>
  `;
}

function wireWorkoutSection() {
  const startBtn = document.getElementById('startSuggestionBtn');
  if (startBtn) {
    startBtn.onclick = () => {
      const { type, id } = startBtn.dataset;
      if (type === 'workout') startWorkout(id);
      else startRunTemplate(id);
    };
  }
  const skipBtn = document.getElementById('skipWeekBtn');
  if (skipBtn) skipBtn.onclick = async () => {
    const ok = await confirmModal('Skip week', 'Skip the rest of this week and move on to the next one? You can undo this on the program page.', 'Skip week', true);
    if (ok) { ProgramRepo.skipWeek(skipBtn.dataset.program, skipBtn.dataset.week); requestRender(); toast('Week skipped'); }
  };
  const openProgBtn = document.getElementById('openPinnedProgramBtn');
  if (openProgBtn) openProgBtn.onclick = () => push({ type: 'programDetail', id: openProgBtn.dataset.id });
  const freeBtn = document.getElementById('freeTrainingBtn');
  if (freeBtn) freeBtn.onclick = () => switchTab('workouts');
}

function renderHabitsSection(habits, today) {
  if (!habits.length) {
    return `<div class="card"><div class="card-sub" style="margin:0;">No habits yet. Add one in the habit tracker.</div></div>
      <div class="tw-links"><button type="button" class="tw-link" id="seeHabitsLink">Open habit tracker</button></div>`;
  }
  const wk = currentWeekColorVar();
  return `
    <div class="tw-list" style="--wk:${wk};">
      ${habits.map(h => {
        const done = HabitRepo.isHabitDoneOnDate(h.id, today);
        // Not every habit is due every day - an interval habit (e.g. a supplement every 5 days)
        // shows an X on a day it's correctly not due, instead of looking like a missed habit.
        const status = h.intervalDays ? HabitRepo.habitDueStatus(h.id, today) : null;
        const dueToday = !status || status.dueToday;
        const meta = !dueToday && !done && status && status.daysUntilDue ? `in ${status.daysUntilDue} day${status.daysUntilDue === 1 ? '' : 's'}`
          : h.autoTrack ? 'auto' : h.weeklyTarget ? `${h.weeklyTarget}× / week` : '';
        return `
        <div class="habit-today-row tw-row${dueToday || done ? '' : ' is-off'}" data-habit="${h.id}" data-due="${dueToday}">
          <span class="tw-check${done ? ' on' : ''}${!dueToday && !done ? ' off' : ''}">${done ? icon('check', 'habit-today-checkmark') : ''}</span>
          <span class="tw-row-label">${esc(h.name)}</span>
          ${meta ? `<span class="tw-row-meta">${meta}</span>` : ''}
        </div>`;
      }).join('')}
    </div>
    <div class="tw-links"><button type="button" class="tw-link" id="seeHabitsLink">Habit tracker</button></div>
  `;
}

function wireHabitsSection(today) {
  document.querySelectorAll('.habit-today-row').forEach(row => {
    row.onclick = () => {
      HabitRepo.toggleHabitLog(row.dataset.habit, today);
      requestRender();
    };
  });
  const link = document.getElementById('seeHabitsLink');
  if (link) link.onclick = () => switchTab('habits');
}

function renderFoodSection(notesToday) {
  return `
    <div class="tw-list">
      ${notesToday.map(n => `<div class="tw-row"><span class="tw-row-label">${esc(n.text)}</span></div>`).join('')}
      <div class="tw-row tw-row-action" id="addFoodNoteBtn"><span class="tw-row-label">${notesToday.length ? 'Edit note' : 'Add note'}</span></div>
    </div>
    <div class="tw-links"><button type="button" class="tw-link" id="seeFoodLink">Food log</button></div>
  `;
}

function wireFoodSection() {
  document.getElementById('addFoodNoteBtn').onclick = () => {
    const existing = FoodNoteRepo.foodNotesByDate(todayStr())[0];
    openFoodNoteModal(existing || null);
  };
  document.getElementById('seeFoodLink').onclick = () => switchTab('food');
}
