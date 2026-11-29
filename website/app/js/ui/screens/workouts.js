/**
 * screens/workouts.js
 * ------------------------------------------------------------------
 * A Workout is a named, colored, ordered list of exercises, each
 * with an optional set/rep target (see models/types.js). This file
 * also hosts the Workouts tab's "+" action, which offers a choice
 * between creating a Workout or a Run Template - since both live
 * side by side in this tab.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, colorChipClass, COLORS, COLOR_NAMES, toast, openModal, closeModal, confirmModal, setTopbar, wireCheckRows, wireExerciseSearch, findExistingExercise, emptyState } from '../helpers.js';
import { push, pop, popToRoot } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as WorkoutRepo from '../../data/workoutRepository.js';
import * as PlanRepo from '../../data/planRepository.js';
import * as ExerciseRepo from '../../data/exerciseRepository.js';
import * as RunRepo from '../../data/runRepository.js';
import { startWorkout, repRangePlaceholder } from './track.js';
import { startRunTemplate, openRunTemplateFormModal } from './runs.js';
import { getHideProgramItems, setHideProgramItems } from '../../data/uiPreferences.js';
import { shareWorkout, importShareButtonHtml, wireImportShareButton } from './settings.js';

export function renderWorkoutsRoot() {
  setTopbar({ title: 'Workouts', action: openNewWorkoutOrRunChoice });
  const allWorkouts = WorkoutRepo.listWorkouts();
  const runTemplates = RunRepo.listRunTemplates();
  const hideProgramItems = getHideProgramItems();
  const workouts = hideProgramItems ? allWorkouts.filter(w => !WorkoutRepo.isWorkoutOnlyInPrograms(w.id)) : allWorkouts;
  const toggleRow = allWorkouts.length ? `
    <label class="filter-toggle-row" style="display:flex;align-items:center;gap:8px;padding:10px 0;">
      <input type="checkbox" id="hideProgramItemsToggle" ${hideProgramItems ? 'checked' : ''} />
      <span style="font-size:13px;color:var(--text-dim);">Hide workouts that only belong to a program</span>
    </label>` : '';
  if (!workouts.length && !runTemplates.length) {
    $app.innerHTML = importShareButtonHtml('workout') + toggleRow + emptyState(
      hideProgramItems && allWorkouts.length ? 'No standalone workouts' : 'No workouts yet',
      hideProgramItems && allWorkouts.length ? 'Every workout you have is currently tied to a program - turn the filter off above to see them.' : 'Create a workout like "Chest Day", or a Run with a name and goal - it doesn\'t need to belong to a plan.'
    );
    wireHideProgramToggle();
    wireImportShareButton('workout');
    return;
  }
  const workoutCards = workouts.map(w => `
    <div class="card card-tap" data-open="${w.id}" style="border-left:3px solid var(--${w.color});">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(w.name)}</div>
          <div class="card-sub">${w.exerciseIds.length} exercise${w.exerciseIds.length === 1 ? '' : 's'}</div>
        </div>
        <span class="swatch ${colorChipClass(w.color)}" title="${w.color}"></span>
      </div>
      <div class="btn-row">
        <button class="btn primary small" data-start="${w.id}">${icon('play')} Start</button>
        <button class="btn ghost small" data-edit="${w.id}">${icon('edit')} Edit</button>
        ${delBtn('Delete', `data-del="${w.id}" style="margin-left:auto;"`)}
      </div>
    </div>
  `).join('');
  const runCards = runTemplates.map(r => `
    <div class="card" style="border-left:3px solid var(--green);">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(r.name)}</div>
          <div class="card-sub">${r.goal ? esc(r.goal) : 'Run'}</div>
        </div>
        <span class="swatch ${colorChipClass(r.color)}" title="${r.color}"></span>
      </div>
      <div class="btn-row">
        <button class="btn primary small" data-startrun="${r.id}">${icon('play')} Start</button>
        <button class="btn ghost small" data-editrun="${r.id}">${icon('edit')} Edit</button>
        ${delBtn('Delete', `data-delrun="${r.id}" style="margin-left:auto;"`)}
      </div>
    </div>
  `).join('');
  $app.innerHTML = importShareButtonHtml('workout') + toggleRow + workoutCards + runCards;
  wireImportShareButton('workout');

  $app.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    push({ type: 'workoutDetail', id: el.dataset.open });
  }));
  $app.querySelectorAll('[data-start]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); startWorkout(b.dataset.start); }));
  $app.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); openWorkoutFormModal(WorkoutRepo.getWorkout(b.dataset.edit)); }));
  wireHideProgramToggle();
  $app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const w = WorkoutRepo.getWorkout(b.dataset.del);
    const planCount = WorkoutRepo.workoutPlanCount(w.id);
    const msg = planCount ? `Delete "${w.name}"? It will be removed from ${planCount} plan${planCount === 1 ? '' : 's'}. Past logged sessions are kept.` : `Delete "${w.name}"? Past logged sessions are kept.`;
    const ok = await confirmModal('Delete workout', msg, 'Delete');
    if (ok) { WorkoutRepo.deleteWorkout(w.id); requestRender(); toast('Workout deleted'); }
  }));
  $app.querySelectorAll('[data-startrun]').forEach(b => b.addEventListener('click', () => startRunTemplate(b.dataset.startrun)));
  $app.querySelectorAll('[data-editrun]').forEach(b => b.addEventListener('click', () => openRunTemplateFormModal(RunRepo.getRunTemplate(b.dataset.editrun))));
  $app.querySelectorAll('[data-delrun]').forEach(b => b.addEventListener('click', async () => {
    const r = RunRepo.getRunTemplate(b.dataset.delrun);
    const planCount = RunRepo.runTemplatePlanCount(r.id);
    const msg = planCount ? `Delete "${r.name}"? It will be removed from ${planCount} plan${planCount === 1 ? '' : 's'}.` : `Delete "${r.name}"?`;
    const ok = await confirmModal('Delete run', msg, 'Delete');
    if (ok) { RunRepo.deleteRunTemplate(r.id); requestRender(); toast('Run deleted'); }
  }));
}

function wireHideProgramToggle() {
  const toggle = document.getElementById('hideProgramItemsToggle');
  if (toggle) toggle.onchange = () => { setHideProgramItems(toggle.checked); requestRender(); };
}

export function openNewWorkoutOrRunChoice() {
  const root = openModal(`
    <h2>New…</h2>
    <div class="btn-row" style="flex-direction:column;">
      <button class="btn primary block" id="chooseWorkout">Workout - exercises &amp; sets</button>
      <button class="btn secondary block" id="chooseRun">Run - name &amp; goal</button>
    </div>
  `);
  root.querySelector('#chooseWorkout').onclick = () => { closeModal(); openWorkoutFormModal(null); };
  root.querySelector('#chooseRun').onclick = () => { closeModal(); openRunTemplateFormModal(null); };
}

export function openWorkoutFormModal(workout) {
  const isEdit = !!workout;
  const exercises = ExerciseRepo.listExercises();
  const selected = new Set(workout ? workout.exerciseIds : []);
  const root = openModal(`
    <h2>${isEdit ? 'Edit Workout' : 'New Workout'}</h2>
    <div class="field"><label>Name</label><input type="text" id="wName" placeholder="e.g. Chest Day" value="${isEdit ? esc(workout.name) : ''}" /></div>
    <div class="field"><label>Color tag</label>
      <div class="btn-row" id="colorPicker">
        ${COLORS.map(c => `<button type="button" class="chip ${colorChipClass(c)}" data-color="${c}" style="opacity:${(workout ? workout.color : 'rust') === c ? '1' : '.4'};border:2px solid ${(workout ? workout.color : 'rust') === c ? '#fff3' : 'transparent'};">${COLOR_NAMES[c]}</button>`).join('')}
      </div>
    </div>
    <div class="field"><label>Exercises</label>
      <div class="field" style="display:flex;gap:6px;margin-bottom:8px;">
        <input type="text" id="quickExName" placeholder="New exercise name" style="flex:1;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);" />
        <button type="button" class="btn secondary small" id="quickExAdd">Add</button>
      </div>
      <div class="check-list" id="wExList">
        ${exercises.length ? exercises.map(x => {
          const t = (workout && workout.targets && workout.targets[x.id]) || {};
          return `
          <div class="check-row" data-row="${x.id}" style="flex-direction:column;align-items:stretch;gap:8px;">
            <label style="display:flex;align-items:center;gap:10px;cursor:pointer;">
              <input type="checkbox" value="${x.id}" ${selected.has(x.id) ? 'checked' : ''} />
              <span class="cr-name">${esc(x.name)}</span>
            </label>
            <div style="display:flex;gap:8px;padding-left:28px;">
              <div style="text-align:center;">
                <div style="font-size:10px;color:var(--text-faint);margin-bottom:3px;">Sets</div>
                <input type="number" inputmode="numeric" class="target-input" data-target-sets="${x.id}" placeholder="-" value="${t.sets || ''}" style="width:60px;background:var(--surface-3);border:1px solid var(--border);border-radius:8px;padding:10px 4px;color:var(--text);font-size:15px;text-align:center;" />
              </div>
              <div style="text-align:center;">
                <div style="font-size:10px;color:var(--text-faint);margin-bottom:3px;">Min reps</div>
                <input type="number" inputmode="numeric" class="target-input" data-target-repmin="${x.id}" placeholder="-" value="${t.repsMin || ''}" style="width:60px;background:var(--surface-3);border:1px solid var(--border);border-radius:8px;padding:10px 4px;color:var(--text);font-size:15px;text-align:center;" />
              </div>
              <div style="text-align:center;">
                <div style="font-size:10px;color:var(--text-faint);margin-bottom:3px;">Max reps</div>
                <input type="number" inputmode="numeric" class="target-input" data-target-repmax="${x.id}" placeholder="-" value="${t.repsMax || ''}" style="width:60px;background:var(--surface-3);border:1px solid var(--border);border-radius:8px;padding:10px 4px;color:var(--text);font-size:15px;text-align:center;" />
              </div>
            </div>
          </div>`;
        }).join('') : '<div class="cr-empty">No exercises yet - add one above.</div>'}
      </div>
      <p style="color:var(--text-dim);font-size:11px;margin-top:6px;">Sets/rep range are optional - set them and Start Workout will pre-fill that many editable sets with the range shown as a hint.</p>
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Create Workout'}</button>
    </div>
  `);
  let color = workout ? workout.color : 'rust';
  wireCheckRows(root);
  wireExerciseSearch(root, '#quickExName', '#wExList');
  root.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => {
    color = b.dataset.color;
    root.querySelectorAll('[data-color]').forEach(x => {
      x.style.opacity = x.dataset.color === color ? '1' : '.4';
      x.style.border = '2px solid ' + (x.dataset.color === color ? '#fff3' : 'transparent');
    });
  }));
  root.querySelector('#quickExAdd').onclick = () => {
    const nameInput = root.querySelector('#quickExName');
    const name = nameInput.value.trim();
    if (!name) return;
    const existing = findExistingExercise(name);
    if (existing) {
      const row = root.querySelector(`#wExList [data-row="${existing.id}"]`);
      if (row) {
        const cb = row.querySelector('input');
        cb.checked = true;
        row.classList.add('checked');
      }
      toast(`"${existing.name}" already exists - selected it`);
      nameInput.value = '';
      nameInput.dispatchEvent(new Event('input'));
      return;
    }
    const ex = ExerciseRepo.createExercise(name);
    const list = root.querySelector('#wExList');
    if (list.querySelector('.cr-empty')) list.innerHTML = '';
    const row = document.createElement('div');
    row.className = 'check-row checked';
    row.dataset.row = ex.id;
    row.style.cssText = 'flex-direction:column;align-items:stretch;gap:8px;';
    row.innerHTML = `
      <label style="display:flex;align-items:center;gap:10px;cursor:pointer;">
        <input type="checkbox" value="${ex.id}" checked />
        <span class="cr-name">${esc(ex.name)}</span>
      </label>
      <div style="display:flex;gap:8px;padding-left:28px;">
        <div style="text-align:center;">
          <div style="font-size:10px;color:var(--text-faint);margin-bottom:3px;">Sets</div>
          <input type="number" inputmode="numeric" class="target-input" data-target-sets="${ex.id}" placeholder="-" style="width:60px;background:var(--surface-3);border:1px solid var(--border);border-radius:8px;padding:10px 4px;color:var(--text);font-size:15px;text-align:center;" />
        </div>
        <div style="text-align:center;">
          <div style="font-size:10px;color:var(--text-faint);margin-bottom:3px;">Min reps</div>
          <input type="number" inputmode="numeric" class="target-input" data-target-repmin="${ex.id}" placeholder="-" style="width:60px;background:var(--surface-3);border:1px solid var(--border);border-radius:8px;padding:10px 4px;color:var(--text);font-size:15px;text-align:center;" />
        </div>
        <div style="text-align:center;">
          <div style="font-size:10px;color:var(--text-faint);margin-bottom:3px;">Max reps</div>
          <input type="number" inputmode="numeric" class="target-input" data-target-repmax="${ex.id}" placeholder="-" style="width:60px;background:var(--surface-3);border:1px solid var(--border);border-radius:8px;padding:10px 4px;color:var(--text);font-size:15px;text-align:center;" />
        </div>
      </div>`;
    list.appendChild(row);
    row.querySelector('input[type=checkbox]').addEventListener('change', function () { row.classList.toggle('checked', this.checked); });
    toast(`"${ex.name}" added to this workout`);
    nameInput.value = '';
    nameInput.dispatchEvent(new Event('input'));
  };
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const name = root.querySelector('#wName').value.trim();
    if (!name) { toast('Give the workout a name'); return; }
    const checkedIds = [...root.querySelectorAll('#wExList input:checked')].map(i => i.value);
    // preserve the existing exercise order - the checklist above is alphabetical for browsing,
    // but the saved order should only change via explicit reordering (up/down arrows)
    const prevOrder = isEdit ? workout.exerciseIds : [];
    const ids = [...prevOrder.filter(id => checkedIds.includes(id)), ...checkedIds.filter(id => !prevOrder.includes(id))];
    const targets = {};
    checkedIds.forEach(id => {
      const setsInp = root.querySelector(`[data-target-sets="${id}"]`);
      const minInp = root.querySelector(`[data-target-repmin="${id}"]`);
      const maxInp = root.querySelector(`[data-target-repmax="${id}"]`);
      const sets = setsInp && setsInp.value ? parseInt(setsInp.value, 10) : null;
      const repsMin = minInp && minInp.value ? parseInt(minInp.value, 10) : null;
      const repsMax = maxInp && maxInp.value ? parseInt(maxInp.value, 10) : null;
      if (sets || repsMin || repsMax) targets[id] = { sets, repsMin, repsMax };
    });
    if (isEdit) {
      WorkoutRepo.updateWorkout(workout.id, { name, color, exerciseIds: ids, targets });
    } else {
      WorkoutRepo.createWorkout(name, color, ids, targets);
    }
    closeModal(); requestRender();
    toast(isEdit ? 'Workout updated' : 'Workout created');
  };
}

export function renderWorkoutDetail(id) {
  const w = WorkoutRepo.getWorkout(id);
  if (!w) { popToRoot(); return; }
  setTopbar({ title: w.name, back: pop });
  const exercises = w.exerciseIds.map(eid => ExerciseRepo.getExercise(eid)).filter(Boolean);
  const plans = PlanRepo.listPlans().filter(p => p.workoutIds.includes(w.id));
  const deload = WorkoutRepo.workoutDeloadSuggestion(w.id);

  $app.innerHTML = `
    ${deload ? `<div class="card" style="margin-bottom:14px;border:1px solid var(--gold);"><div class="card-title" style="font-size:15px;color:var(--gold);">Consider a lighter week</div><div class="card-sub">Your last ${deload.sessionCount} sessions here averaged RPE ${deload.avgRpe} - that's consistently high effort. A deload week (less weight or volume) can help you keep progressing.</div></div>` : ''}
    <div class="card-row" style="margin-bottom:14px;">
      <span class="swatch ${colorChipClass(w.color)}" title="${w.color}"></span>
      <div class="btn-row" style="margin:0;">
        <button class="btn secondary small" id="shareBtn">${icon('upload')} Share</button>
        <button class="btn secondary small" id="editBtn">${icon('edit')} Edit</button>
        ${delBtn('Delete', 'id="delBtn"')}
      </div>
    </div>

    <button class="btn primary block" id="startBtn" style="margin-bottom:18px;">${icon('play')} Start Workout</button>

    <div class="section-label">Exercises (${exercises.length})</div>
    ${exercises.length ? exercises.map((x, i) => {
      const t = (w.targets && w.targets[x.id]) || null;
      const tLabel = t && t.sets ? `${t.sets} sets${(t.repsMin || t.repsMax) ? ` × ${repRangePlaceholder(t)}` : ''}` : '';
      return `
      <div class="card" style="margin-bottom:8px;padding:12px 14px;border-left:3px solid var(--${w.color});">
        <div class="card-row">
          <div><span>${esc(x.name)}</span>${tLabel ? `<div class="card-sub">${esc(tLabel)}</div>` : ''}</div>
          <div class="btn-row" style="margin:0;gap:2px;">
            <button class="btn ghost small" data-up="${x.id}" ${i === 0 ? 'disabled style="opacity:.3;"' : ''} aria-label="Move up">${icon('up')}</button>
            <button class="btn ghost small" data-down="${x.id}" ${i === exercises.length - 1 ? 'disabled style="opacity:.3;"' : ''} aria-label="Move down">${icon('down')}</button>
            ${delBtn('Remove exercise', `data-rmex="${x.id}"`, { iconOnly: true })}
          </div>
        </div>
      </div>`;
    }).join('') : '<div class="card"><p style="color:var(--text-dim);font-size:13px;">No exercises linked yet.</p></div>'}
    <button class="btn ghost small" id="addExBtn" style="margin:6px 0 20px;">${icon('plus')} Add exercise</button>

    <div class="section-label">In Plans</div>
    ${plans.length ? `<div class="chip-row">${plans.map(p => `<span class="chip outline">${esc(p.name)}</span>`).join('')}</div>` : '<p style="color:var(--text-dim);font-size:13px;">Not part of any plan.</p>'}
  `;

  document.getElementById('startBtn').onclick = () => startWorkout(w.id);
  document.getElementById('shareBtn').onclick = () => shareWorkout(w.id);
  document.getElementById('editBtn').onclick = () => openWorkoutFormModal(w);
  document.getElementById('delBtn').onclick = async () => {
    const planCount = WorkoutRepo.workoutPlanCount(w.id);
    const msg = planCount ? `Delete "${w.name}"? It will be removed from ${planCount} plan${planCount === 1 ? '' : 's'}. Past logged sessions are kept.` : `Delete "${w.name}"? Past logged sessions are kept.`;
    const ok = await confirmModal('Delete workout', msg, 'Delete');
    if (ok) { WorkoutRepo.deleteWorkout(w.id); pop(); toast('Workout deleted'); }
  };
  document.getElementById('addExBtn').onclick = () => addExerciseToWorkoutModal(w);
  $app.querySelectorAll('[data-rmex]').forEach(b => b.addEventListener('click', () => {
    WorkoutRepo.removeExerciseFromWorkout(w.id, b.dataset.rmex); requestRender();
  }));
  $app.querySelectorAll('[data-up]').forEach(b => b.addEventListener('click', () => {
    WorkoutRepo.moveExerciseInWorkout(w.id, b.dataset.up, -1); requestRender();
  }));
  $app.querySelectorAll('[data-down]').forEach(b => b.addEventListener('click', () => {
    WorkoutRepo.moveExerciseInWorkout(w.id, b.dataset.down, 1); requestRender();
  }));
}

export function addExerciseToWorkoutModal(workout) {
  const avail = ExerciseRepo.listExercises().filter(x => !workout.exerciseIds.includes(x.id));
  const root = openModal(`
    <h2>Add Exercise</h2>
    <div class="field" style="display:flex;gap:6px;">
      <input type="text" id="quickName" placeholder="New exercise name" style="flex:1;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);" />
      <button type="button" class="btn secondary small" id="quickAdd">Add new</button>
    </div>
    <div class="check-list" id="exList">
      ${avail.length ? avail.map(x => `
        <label class="check-row" data-row="${x.id}">
          <input type="checkbox" value="${x.id}" />
          <span class="cr-name">${esc(x.name)}</span>
        </label>`).join('') : '<div class="cr-empty">All exercises already added.</div>'}
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">Add Selected</button>
    </div>
  `);
  wireCheckRows(root);
  wireExerciseSearch(root, '#quickName', '#exList');
  root.querySelector('#quickAdd').onclick = () => {
    const inp = root.querySelector('#quickName');
    const name = inp.value.trim();
    if (!name) return;
    const existing = findExistingExercise(name);
    const ex = existing || ExerciseRepo.createExercise(name);
    if (existing) toast(`"${existing.name}" already exists - added it`);
    WorkoutRepo.addExerciseToWorkout(workout.id, ex.id);
    closeModal(); requestRender();
  };
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const ids = [...root.querySelectorAll('#exList input:checked')].map(i => i.value);
    ids.forEach(id => WorkoutRepo.addExerciseToWorkout(workout.id, id));
    closeModal(); requestRender();
  };
}
