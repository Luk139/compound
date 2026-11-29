/**
 * screens/exercises.js
 * ------------------------------------------------------------------
 * An Exercise is just a name - PRs and history are computed here by
 * scanning logged sessions (see data/exerciseRepository.js), not
 * stored on the exercise itself.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, formatDateLong, formatSet, formatPR, emptyState } from '../helpers.js';
import { push, pop, popToRoot } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as ExerciseRepo from '../../data/exerciseRepository.js';

export function renderExercisesRoot() {
  setTopbar({ title: 'Exercises', action: () => openExerciseFormModal(null) });
  const list = ExerciseRepo.listExercises();
  if (!list.length) {
    $app.innerHTML = emptyState('No exercises yet', 'Add individual exercises, then group them into workouts.');
    return;
  }
  $app.innerHTML = list.map(x => {
    const pr = ExerciseRepo.exercisePR(x.id);
    return `
    <div class="card card-tap" data-open="${x.id}" style="padding:12px 14px;border-left:3px solid var(--plum);">
      <div class="card-row">
        <div>
          <div class="card-title" style="font-size:16px;">${esc(x.name)}</div>
          <div class="card-sub">${pr ? `PR: ${formatPR(pr)}` : `Used in ${ExerciseRepo.exerciseUsageCount(x.id)} workout${ExerciseRepo.exerciseUsageCount(x.id) === 1 ? '' : 's'}`}</div>
        </div>
        <div class="btn-row" style="margin:0;">
          <button class="btn ghost small" data-edit="${x.id}">${icon('edit')}</button>
          ${delBtn('Delete', `data-del="${x.id}"`, { iconOnly: true })}
        </div>
      </div>
    </div>
  `;
  }).join('');
  $app.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    push({ type: 'exerciseDetail', id: el.dataset.open });
  }));
  $app.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); openExerciseFormModal(ExerciseRepo.getExercise(b.dataset.edit)); }));
  $app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const x = ExerciseRepo.getExercise(b.dataset.del);
    const uses = ExerciseRepo.exerciseUsageCount(x.id);
    const msg = uses ? `Delete "${x.name}"? It will be removed from ${uses} workout${uses === 1 ? '' : 's'}.` : `Delete "${x.name}"?`;
    const ok = await confirmModal('Delete exercise', msg, 'Delete');
    if (ok) { ExerciseRepo.deleteExercise(x.id); requestRender(); toast('Exercise deleted'); }
  }));
}

export function renderExerciseDetail(id) {
  const x = ExerciseRepo.getExercise(id);
  if (!x) { popToRoot(); return; }
  setTopbar({ title: x.name, back: pop });
  const pr = ExerciseRepo.exercisePR(id);
  const history = ExerciseRepo.exerciseHistory(id).slice().reverse();
  const uses = ExerciseRepo.exerciseUsageCount(id);

  $app.innerHTML = `
    <div class="card" style="margin-bottom:14px;">
      <div class="card-row">
        <div>
          <div class="card-title">Personal Record</div>
          <div class="card-sub">${pr ? `${formatPR(pr)} - ${formatDateLong(pr.date)}` : 'No sets logged yet'}</div>
        </div>
      </div>
    </div>

    <div class="btn-row" style="margin-bottom:18px;">
      <button class="btn secondary small" id="editBtn">${icon('edit')} Rename</button>
      ${delBtn('Delete', 'id="delBtn" style="margin-left:auto;"')}
    </div>

    <div class="section-label">History (${history.length} session${history.length === 1 ? '' : 's'})</div>
    ${history.length ? history.map(h => `
      <div class="card" style="margin-bottom:8px;padding:12px 14px;">
        <div class="card-row"><span style="font-family:var(--font-mono);color:var(--text-dim);font-size:13px;">${formatDateLong(h.date)}</span></div>
        <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;">
          ${h.sets.map(s => `<span class="chip outline">${formatSet(s)}</span>`).join('')}
        </div>
      </div>
    `).join('') : '<div class="card"><p style="color:var(--text-dim);font-size:13px;">No sets logged for this exercise yet.</p></div>'}
  `;

  document.getElementById('editBtn').onclick = () => openExerciseFormModal(x);
  document.getElementById('delBtn').onclick = async () => {
    const msg = uses ? `Delete "${x.name}"? It will be removed from ${uses} workout${uses === 1 ? '' : 's'}.` : `Delete "${x.name}"?`;
    const ok = await confirmModal('Delete exercise', msg, 'Delete');
    if (ok) { ExerciseRepo.deleteExercise(x.id); pop(); toast('Exercise deleted'); }
  };
}

export function openExerciseFormModal(ex) {
  const isEdit = !!ex;
  const root = openModal(`
    <h2>${isEdit ? 'Edit Exercise' : 'New Exercise'}</h2>
    <div class="field"><label>Name</label><input type="text" id="exName" placeholder="e.g. Bulgarian Split Squat" value="${isEdit ? esc(ex.name) : ''}" /></div>
    <div class="field"><label>Muscle group (optional)</label><select id="exMuscle"><option value="">None</option>${ExerciseRepo.MUSCLES.map(m => `<option ${isEdit && ex.muscle === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Create'}</button>
    </div>
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const name = root.querySelector('#exName').value.trim();
    if (!name) { toast('Give the exercise a name'); return; }
    const muscle = root.querySelector('#exMuscle').value || null;
    if (isEdit) ExerciseRepo.renameExercise(ex.id, name, muscle); else ExerciseRepo.createExercise(name, muscle);
    closeModal(); requestRender();
  };
  setTimeout(() => root.querySelector('#exName').focus(), 50);
}
