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

import { seasonCard, wireSeasonCard } from '../seasonal.js';
import { $app } from '../dom.js';
import { icon, esc, setTopbar, emptyState, confirmModal, toast, largeTitle } from '../helpers.js';
import { habitCircle, currentWeekColorVar } from './habits.js';
import * as ExerciseRepo from '../../data/exerciseRepository.js';
import { switchTab, push } from '../../state/navigation.js';
import * as ProgramRepo from '../../data/programRepository.js';
import { requestRender } from '../../state/renderBus.js';
import { todayStr } from '../../data/storage.js';
import { computeTodaysWorkout } from '../../data/todaysWorkout.js';
import * as HabitRepo from '../../data/habitRepository.js';
import * as FoodNoteRepo from '../../data/foodNoteRepository.js';
import * as SessionRepo from '../../data/sessionRepository.js';
import * as RunRepo from '../../data/runRepository.js';
import * as PlanRepo from '../../data/planRepository.js';
import { startWorkout, workoutProgress } from './track.js';
import { trackStateBox } from '../../state/trackState.js';
import { startRunTemplate } from './runs.js';
import { openFoodNoteModal, autoEstimate } from './food.js';
import * as FoodAI from '../../data/foodAI.js';
import * as AI from '../../data/macroAI.js';

function workoutLoggedToday() {
  const today = todayStr();
  return SessionRepo.listSessions().some(s => s.date === today) || RunRepo.listRuns().some(r => r.date === today);
}

export function renderTodaysWorkout() {
  setTopbar({ title: 'Today' });
  const today = todayStr();
  const result = computeTodaysWorkout();
  const habits = HabitRepo.listHabits();
  // A habit that isn't due today (an interval habit mid-cycle) doesn't count against the day
  const dueHabits = habits.filter(h => HabitRepo.habitDueStatus(h.id, today).dueToday || HabitRepo.isHabitDoneOnDate(h.id, today));
  const habitsDoneToday = dueHabits.filter(h => HabitRepo.isHabitDoneOnDate(h.id, today)).length;
  const foodNotesToday = FoodNoteRepo.foodNotesByDate(today);
  const workoutDone = workoutLoggedToday();
  const doneCount = (workoutDone ? 1 : 0) + habitsDoneToday + (foodNotesToday.length ? 1 : 0);
  const totalCount = 1 + dueHabits.length + 1;
  const dateLabel = new Date(today + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  $app.innerHTML = `
    ${largeTitle('Today', dateLabel)}
    ${seasonCard()}
    ${renderCompletionCard(doneCount, totalCount, dateLabel, {
      workout: workoutDone, habitsDone: habitsDoneToday, habitsDue: dueHabits.length, food: foodNotesToday.length,
    })}
    ${renderWorkoutSection(result)}
    <div class="g-label">Habits${dueHabits.length ? ` · ${habitsDoneToday} of ${dueHabits.length}` : ''}<span class="g-label-right"><button type="button" class="g-link" id="seeHabitsLink">All Habits</button></span></div>
    ${renderHabitsSection(habits, today)}
    ${renderWeekSection(result)}
    <div class="g-label">Food<span class="g-label-right"><button type="button" class="g-link" id="seeFoodLink">Food Log</button></span></div>
    ${renderFoodSection(foodNotesToday)}
  `;

  wireWorkoutSection();
  wireWeekReorder(result);
  wireHabitsSection(today);
  wireFoodSection();
  wireSeasonCard();
}

const TRI_ICONS = {
  workouts: ['var(--sec-workouts)', '<path d="M2.5 12h2M19.5 12h2M6 12h12M6 8v8M18 8v8"/>'],
  habits: ['var(--sec-habits)', '<path d="M4 6l1.5 1.5L8 5"/><path d="M11 6h9"/><path d="M4 12l1.5 1.5L8 11"/><path d="M11 12h9"/><path d="M4 18l1.5 1.5L8 16"/><path d="M11 18h9"/>'],
  food: ['var(--sec-food)', '<path d="M4 12h16a8 6 0 0 1-16 0z"/><path d="M9 12V8M12 12V6M15 12V8"/>'],
};
/** Colored icon tile, only visible in the Classic look (see css/look.css). */
function triIcon(k) {
  const [c, p] = TRI_ICONS[k];
  return `<span class="sec-ic tri-ic" style="--c:${c}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg></span>`;
}

function renderCompletionCard(done, total, dateLabel, st) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const r = 24, c = 2 * Math.PI * r;
  const ios = document.documentElement.classList.contains('ios');
  return `
    <div class="g-card td-sum">
      <div class="td-ring">
        <svg width="58" height="58" viewBox="0 0 58 58" aria-hidden="true">
          <circle cx="29" cy="29" r="${r}" fill="none" stroke="var(--habit)" stroke-opacity=".22" stroke-width="7"/>
          ${pct ? `<circle cx="29" cy="29" r="${r}" fill="none" stroke="var(--habit)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${((pct / 100) * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 29 29)"/>` : ''}
        </svg>
        <div><b>${pct}%</b><small>${done} of ${total} done${ios ? '' : ` · ${esc(dateLabel)}`}</small></div>
      </div>
      <div class="td-tri">
        <div>${triIcon('workouts')}<small>Workout</small><b class="${st.workout ? 'ok' : 'dim'}">${st.workout ? 'Done' : 'Not yet'}</b></div>
        <div>${triIcon('habits')}<small>Habits</small><b>${st.habitsDone} of ${st.habitsDue}</b></div>
        <div>${triIcon('food')}<small>Food</small><b class="${st.food ? 'ok' : 'dim'}">${st.food ? 'Logged' : 'Nothing yet'}</b></div>
      </div>
    </div>`;
}

function itemTile(item) {
  const color = item.type === 'workout' ? `var(--${item.data.color || 'habit'})` : 'var(--green)';
  const path = item.type === 'workout' ? '<path d="M2.5 12h2M19.5 12h2M6 12h12M6 8v8M18 8v8"/>' : '<path d="M2 13h3l2-6 3 11 2.5-9 2 4H22"/>';
  return `<span class="td-tile" style="background:${color}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg></span>`;
}
function itemSub(item) {
  if (item.type !== 'workout') return item.data.goal || 'Run';
  const names = item.data.exerciseIds.map(id => (ExerciseRepo.getExercise(id) || {}).name).filter(Boolean);
  const n = item.data.exerciseIds.length;
  return `${n} exercise${n === 1 ? '' : 's'}${names.length ? ' · ' + names.join(', ') : ''}`;
}

function renderNextCard(item, allDone) {
  if (allDone) return `<div class="g-card td-next"><div class="td-nx"><div class="g-grow"><b>Nice work</b><small>Everything for today is logged.</small></div></div></div>`;
  if (!item) return `<div class="g-card td-next"><div class="td-nx"><div class="g-grow"><b>Nothing to suggest</b><small>This plan has no workouts or runs yet.</small></div></div></div>`;
  return `
    <div class="g-card td-next">
      <div class="td-nx">${itemTile(item)}<div class="g-grow"><b>${esc(item.data.name)}</b><small>${esc(itemSub(item))}</small></div></div>
      <div class="td-btns">
        <button class="g-pill" id="startSuggestionBtn" data-type="${item.type}" data-id="${item.data.id}">${startLabel(item)}</button>
        <button class="g-pill gray" id="freeTrainingBtn">Free</button>
      </div>
    </div>`;
}

function renderWorkoutSection(result) {
  if (result.source === 'none') {
    return `<div class="g-label">Workout</div>
      <div class="g-card"><div class="g-row"><span class="g-grow">No program or plan pinned<small class="g-sub">Pin one from its page and Today shows what's next.</small></span></div>
      <button type="button" class="g-action" id="freeTrainingBtn">Free Training</button></div>`;
  }
  if (result.source === 'program-finished') {
    return `<div class="g-label">${esc(result.program.name)}</div>
      <div class="g-card"><div class="g-row"><span class="g-grow">Program finished<small class="g-sub">Every week is done or skipped.</small></span></div>
      <button type="button" class="g-action" id="openPinnedProgramBtn" data-id="${result.program.id}">Open Program</button>
      <button type="button" class="g-action" id="freeTrainingBtn">Free Training</button></div>`;
  }
  if (result.source === 'program') {
    const { item, allDone } = result;
    return `
      <div class="g-label">${allDone ? 'Done for today' : 'Up next'}</div>
      ${renderNextCard(item, allDone)}`;
  }
  return `
    <div class="g-label">${result.allDone ? 'Done for today' : 'Up next'} · ${esc(result.plan.name)}</div>
    ${renderNextCard(result.item, result.allDone)}`;
}

const GRIP = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';

/** The rest of this week's plan, under the habits: a checklist you can reorder by dragging the
 *  grip on the right. The new order is saved to the week's plan, so "Up next" follows it. */
function renderWeekSection(result) {
  if (result.source !== 'program') return '';
  const { program, week, weekIndex, weekCount, item, daily, weekProgress, daysProgress, weekItems, plan } = result;
  const countText = daily ? `${daysProgress.done} of ${daysProgress.total} days` : `${weekProgress.doneCount} of ${weekProgress.totalCount}`;
  const canReorder = !!plan && (weekItems || []).length > 1;
  let nextMarked = false;
  const rows = (weekItems || []).map(({ item: it, done }, i) => {
    const isNext = !done && !nextMarked && item && it.data.id === item.data.id && it.type === item.type;
    if (isNext) nextMarked = true;
    return `<div class="g-row td-wk-row${it.type === 'workout' ? ' tap' : ''}" data-idx="${i}" ${it.type === 'workout' ? `data-open-item="${it.data.id}"` : ''} style="--wk:var(--habit)">${habitCircle(done ? 'done' : 'due')}<span class="g-grow${done ? ' dim' : ''}">${esc(it.data.name)}</span>${isNext ? '<span class="g-val accent">Up next</span>' : done ? '<span class="g-val">Done</span>' : ''}${canReorder ? `<span class="td-grip" aria-label="Drag to reorder">${GRIP}</span>` : ''}</div>`;
  }).join('');
  return `
    <div class="g-label">${esc(program.name)} · ${esc(week.label || `Week ${weekIndex + 1}`)} of ${weekCount}<span class="g-label-right"><span class="g-count">${countText}</span></span></div>
    <div class="g-card" id="tdWeekCard">${rows}<button type="button" class="g-action" id="skipWeekBtn" data-program="${program.id}" data-week="${week.id}">Skip Week</button></div>
    ${canReorder ? '<div class="g-foot">Drag the dots on the right to change the order. Up next follows it.</div>' : ''}`;
}

/** Drag-and-drop for the week rows (touch and mouse). Only the grip starts a drag, so tapping a
 *  row still opens the workout and scrolling still works everywhere else. */
function wireWeekReorder(result) {
  const card = document.getElementById('tdWeekCard');
  if (!card || result.source !== 'program' || !result.plan) return;
  const rows = [...card.querySelectorAll('.td-wk-row')];
  card.querySelectorAll('.td-grip').forEach(grip => {
    grip.addEventListener('click', e => e.stopPropagation());
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const row = grip.closest('.td-wk-row');
      const from = rows.indexOf(row);
      const h = row.getBoundingClientRect().height;
      const startY = e.clientY;
      let to = from;
      row.classList.add('dragging');
      try { grip.setPointerCapture(e.pointerId); } catch (err) { /* older WebViews */ }
      const move = (ev) => {
        const dy = ev.clientY - startY;
        row.style.transform = `translateY(${dy}px)`;
        to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
        rows.forEach((r, i) => {
          if (r === row) return;
          let shift = 0;
          if (from < to && i > from && i <= to) shift = -h;
          if (from > to && i < from && i >= to) shift = h;
          r.style.transform = shift ? `translateY(${shift}px)` : '';
        });
      };
      const end = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', end);
        grip.removeEventListener('pointercancel', end);
        rows.forEach(r => { r.style.transform = ''; });
        row.classList.remove('dragging');
        if (to === from) return;
        const visible = result.weekItems.map(w => w.src);
        const [moved] = visible.splice(from, 1);
        visible.splice(to, 0, moved);
        const rest = (result.plan.itemOrder || []).filter(x => !visible.includes(x)); // e.g. a deleted workout's leftover entry
        PlanRepo.updatePlan(result.plan.id, { itemOrder: [...visible, ...rest] });
        if (navigator.vibrate) navigator.vibrate(10);
        requestRender();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', end);
      grip.addEventListener('pointercancel', end);
    });
  });
}

/** "Continue (3/12 sets)" when this exact workout is already being logged, otherwise "Start". */
function startLabel(item) {
  const running = trackStateBox.current;
  if (item.type !== 'workout' || !running || running.workoutId !== item.data.id) return 'Start';
  const p = workoutProgress();
  return `Continue (${p.filled}/${p.total} sets)`;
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
  document.querySelectorAll('[data-open-item]').forEach(row => row.onclick = () => {
    push({ type: 'workoutDetail', id: row.dataset.openItem });
  });
  const freeBtn = document.getElementById('freeTrainingBtn');
  if (freeBtn) freeBtn.onclick = () => switchTab('workouts');
}

function renderHabitsSection(habits, today) {
  if (!habits.length) {
    return `<div class="g-card"><div class="g-row"><span class="g-grow dim">No habits yet. Add one under Habits.</span></div></div>`;
  }
  const wk = currentWeekColorVar();
  return `
    <div class="g-card" style="--wk:${wk};">
      ${habits.map(h => {
        const done = HabitRepo.isHabitDoneOnDate(h.id, today);
        const status = HabitRepo.habitDueStatus(h.id, today);
        const dueToday = status.dueToday;
        const weekly = HabitRepo.isWeeklyHabit(h) ? `${Math.min(HabitRepo.weekDoneCount(h.id, today), h.weeklyTarget)}/${h.weeklyTarget} this week` : '';
        const meta = status.rest ? `Rest · ${weekly}` : !dueToday && !done && status.daysUntilDue ? `in ${status.daysUntilDue} day${status.daysUntilDue === 1 ? '' : 's'}`
          : [weekly, h.autoTrack ? 'Auto' : ''].filter(Boolean).join(' · ');
        return `<div class="habit-today-row g-row tap" data-habit="${h.id}" data-due="${dueToday}">
          ${habitCircle(done ? 'done' : status.rest ? 'rest' : dueToday ? 'due' : 'nd')}
          <span class="g-grow${dueToday || done ? '' : ' dim'}">${esc(h.name)}</span>
          ${meta ? `<span class="g-val">${meta}</span>` : ''}
        </div>`;
      }).join('')}
    </div>`;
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
  const mode = AI.getFoodMode();
  const n = notesToday[0];
  const lines = n ? FoodAI.linesOf(n.text) : [];
  const cache = (n && n.aiLines) || {};
  const pending = n && mode === 'ai' && FoodAI.aiOn() && FoodAI.needsEstimate(n);
  const goal = Number(AI.getAISettings().kcalGoal) || 0;
  const kcal = n && n.calories != null ? n.calories : null;
  const total = mode === 'text' ? '' : kcal == null ? (pending ? '<div class="g-row fd-total"><span class="g-grow g-sub">Estimating kcal…</span></div>' : '') : `<div class="g-row fd-total"><span class="g-grow"><b>${kcal} kcal</b>${n.protein != null ? ` · ${n.protein} g protein` : ''}${pending ? ' <span class="g-sub">· estimating…</span>' : ''}</span>${goal ? `<span class="g-val ${kcal > goal ? 'fd-over' : 'accent'}">${kcal <= goal ? `${goal - kcal} left` : `${kcal - goal} over`}</span>` : ''}</div>`;
  return `
    <div class="g-card">
      ${lines.map(l => `<div class="g-row"><span class="g-grow g-multiline">${esc(l)}</span>${mode === 'ai' && cache[l] && !n.macrosManual ? `<span class="g-val">${cache[l].calories} kcal</span>` : ''}</div>`).join('')}
      ${total}
      <form class="g-row fd-add" id="fdAddForm"><input type="text" id="fdAddText" placeholder="Add food, e.g. Skyr with banana" autocomplete="off" enterkeyhint="done" /><button type="submit" class="fd-add-btn">Add</button></form>
      ${n ? '<button type="button" class="g-action" id="addFoodNoteBtn">Edit Note</button>' : ''}
    </div>`;
}

function wireFoodSection() {
  const edit = document.getElementById('addFoodNoteBtn');
  if (edit) edit.onclick = () => openFoodNoteModal(FoodNoteRepo.foodNotesByDate(todayStr())[0] || null);
  document.getElementById('seeFoodLink').onclick = () => switchTab('food');
  // quick add: one line onto today's note; in AI mode it's estimated right away
  document.getElementById('fdAddForm').onsubmit = (e) => {
    e.preventDefault();
    const inp = document.getElementById('fdAddText');
    const line = inp.value.trim();
    if (!line) { inp.focus(); return; }
    const ex = FoodNoteRepo.foodNotesByDate(todayStr())[0];
    const saved = ex
      ? FoodNoteRepo.saveFoodNote({ ...ex, text: [String(ex.text || '').trim(), line].filter(Boolean).join('\n') })
      : FoodNoteRepo.saveFoodNote({ date: todayStr(), text: line });
    inp.value = '';
    requestRender();
    if (saved && AI.getFoodMode() === 'ai' && FoodAI.aiOn() && FoodAI.needsEstimate(saved)) autoEstimate(saved.id);
    else toast('Added');
  };
}
