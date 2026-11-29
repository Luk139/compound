/**
 * screens/programs.js
 * ------------------------------------------------------------------
 * A Program sequences existing Plans across weeks, with a per-week
 * note (e.g. "Deload: 60% volume"). Weeks are not tied to dates: the
 * current week is the first one not finished or skipped (see
 * data/programProgress.js). Each week can be skipped / un-skipped,
 * and the whole program restarted from week 1.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, emptyState, largeTitle } from '../helpers.js';
import { habitCircle } from './habits.js';
import { resolveItem } from '../../data/todaysWorkout.js';
import { push, pop, popToRoot } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as ProgramRepo from '../../data/programRepository.js';
import * as PlanRepo from '../../data/planRepository.js';
import * as WorkoutRepo from '../../data/workoutRepository.js';
import * as RunRepo from '../../data/runRepository.js';
import * as PinRepo from '../../data/pinRepository.js';
import { importShareButtonHtml, wireImportShareButton } from './settings.js';

export function renderProgramsRoot() {
  setTopbar({ title: 'Programs', action: openNewProgramModal });
  const programs = ProgramRepo.listPrograms();
  if (!programs.length) {
    $app.innerHTML = importShareButtonHtml('program') + emptyState('No programs yet', 'A program sequences your plans across weeks - like 3 weeks normal, 1 week deload.');
    wireImportShareButton('program');
    return;
  }
  const pinnedId = PinRepo.getPinnedProgramId();
  const ordered = [...programs].sort((a, b) => (b.id === pinnedId) - (a.id === pinnedId));
  $app.innerHTML = importShareButtonHtml('program') + ordered.map(pr => {
    const pinned = pr.id === pinnedId;
    const st = ProgramRepo.getProgramState(pr);
    const total = pr.weeks.length;
    const pct = total ? Math.round((st.finishedCount / total) * 100) : 0;
    const where = st.finished ? 'Finished' : st.currentIndex >= 0 ? `Week ${st.currentIndex + 1} of ${total}` : `${total} week${total === 1 ? '' : 's'}`;
    return `
    <div class="card card-tap${pinned ? ' is-current' : ''}" data-open="${pr.id}">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(pr.name)}</div>
          <div class="card-sub">${pinned || st.finishedCount ? where : `${total} week${total === 1 ? '' : 's'}`}${st.finishedCount && !st.finished ? ` · ${st.finishedCount} done` : ''}</div>
        </div>
        ${pinned ? '<span class="chip c-habit">Current</span>' : st.finished ? '<span class="chip c-green">Done</span>' : ''}
      </div>
      ${pinned ? `<div class="progress-bar" style="margin-top:12px;"><div class="progress-bar-fill" style="width:${Math.max(pct, 2)}%;"></div></div>` : ''}
    </div>`;
  }).join('');
  $app.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => push({ type: 'programDetail', id: el.dataset.open })));
  wireImportShareButton('program');
}

export function openNewProgramModal() {
  const root = openModal(`
    <h2>New Program</h2>
    <div class="field"><label>Name</label><input type="text" id="prName" placeholder="e.g. 4-Week Strength Block" /></div>
    <div class="field"><label>Goal (optional)</label><input type="text" id="prGoal" placeholder="e.g. Build to a 130kg bench" /></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">Create Program</button>
    </div>
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const name = root.querySelector('#prName').value.trim();
    if (!name) { toast('Give the program a name'); return; }
    const goal = root.querySelector('#prGoal').value.trim();
    ProgramRepo.createProgram(name, goal);
    closeModal(); requestRender();
    toast('Program created');
  };
}

export function editProgramModal(program) {
  const root = openModal(`
    <h2>Edit Program</h2>
    <div class="field"><label>Name</label><input type="text" id="prName" value="${esc(program.name)}" /></div>
    <div class="field"><label>Goal (optional)</label><input type="text" id="prGoal" value="${esc(program.goal || '')}" /></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">Save</button>
    </div>
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const name = root.querySelector('#prName').value.trim();
    if (!name) { toast('Name can\'t be empty'); return; }
    const goal = root.querySelector('#prGoal').value.trim();
    ProgramRepo.updateProgram(program.id, { name, goal });
    closeModal(); requestRender();
  };
}

export function renderProgramDetail(id) {
  const program = ProgramRepo.getProgram(id);
  if (!program) { popToRoot(); return; }
  setTopbar({ title: program.name, back: pop });
  const weeks = program.weeks;
  const state = ProgramRepo.getProgramState(program);
  const isPinned = PinRepo.getPinnedProgramId() === program.id;
  const cur = state.currentIndex >= 0 ? state.weeks[state.currentIndex] : null;

  // 8-segment bar: done/skipped weeks full, the current one partly filled
  const segs = state.weeks.map(ws => {
    if (ws.status === 'done') return '<i class="full"></i>';
    if (ws.status === 'skipped') return '<i class="skip"></i>';
    if (ws.status === 'current') {
      const f = ws.daily ? ws.daysDone / ws.daysTotal : (ws.totalCount ? ws.doneCount / ws.totalCount : 0);
      return `<i style="--f:${Math.round(f * 100)}%" class="part"></i>`;
    }
    return '<i></i>';
  }).join('');
  const heroLabel = state.finished ? 'Finished' : weeks.length ? `Week ${state.currentIndex + 1} of ${weeks.length}` : 'No weeks yet';
  const heroSub = cur ? (cur.daily ? `${cur.daysDone} of ${cur.daysTotal} days this week` : `${cur.doneCount} of ${cur.totalCount} sessions this week`) : `${state.finishedCount} of ${weeks.length} weeks done`;

  let curHtml = '';
  if (cur) {
    const nxt = ProgramRepo.nextItem(cur);
    let marked = false;
    const rows = cur.items.map((it, i) => {
      const r = resolveItem(it);
      if (!r) return '';
      const done = !!cur.doneFlags[i];
      const isNext = !done && !marked && nxt && nxt.id === it.id && nxt.type === it.type;
      if (isNext) marked = true;
      return `<div class="g-row${r.type === 'workout' ? ' tap' : ''}" ${r.type === 'workout' ? `data-workout="${r.data.id}"` : ''} style="--wk:var(--habit)">${habitCircle(done ? 'done' : 'due')}<span class="g-grow${done ? ' dim' : ''}">${esc(r.data.name)}</span>${isNext ? '<span class="g-val accent">Up next</span>' : done ? '<span class="g-val">Done</span>' : ''}</div>`;
    }).join('');
    curHtml = `
      <div class="g-label">${esc(cur.week.label)} · Current</div>
      <div class="g-card">${rows || '<div class="g-row"><span class="g-grow dim">This week has no plan yet.</span></div>'}
        ${cur.plan ? `<button type="button" class="g-action" data-viewplan="${cur.plan.id}">Open Plan</button>` : ''}
        <button type="button" class="g-action" data-skipweek="${cur.week.id}">Skip ${esc(cur.week.label)}</button>
      </div>
      ${cur.week.note ? `<div class="g-foot">${esc(cur.week.note)}</div>` : ''}`;
  }

  const weekRows = weeks.map((w, i) => {
    const ws = state.weeks[i];
    const mark = ws.status === 'done' ? `<span class="pg-num done">✓</span>` : ws.status === 'skipped' ? `<span class="pg-num skip">${i + 1}</span>` : `<span class="pg-num${ws.status === 'current' ? ' cur' : ''}">${i + 1}</span>`;
    const sub = [ws.plan ? ws.plan.name : 'No plan', ws.status === 'skipped' ? 'skipped' : ws.totalCount ? `${ws.totalCount} sessions` : ''].filter(Boolean).join(' · ');
    return `<div class="g-row tap pg-week${ws.status === 'skipped' ? ' dim' : ''}" data-week="${w.id}">${mark}<span class="g-grow">${esc(w.label)}${w.note ? ` <span class="pg-note">${esc(w.note)}</span>` : ''}<small class="g-sub">${esc(sub)}</small></span><span class="g-chev">›</span></div>`;
  }).join('');

  $app.innerHTML = `
    ${largeTitle(program.name)}
    <div class="g-card pg-hero"><div class="pg-bar">${segs}</div><div class="pg-txt"><b>${heroLabel}</b><span>${heroSub}</span></div></div>
    ${program.goal ? `<p class="pg-goal">${esc(program.goal)}</p>` : ''}
    ${curHtml}
    <div class="g-label">All weeks<span class="g-label-right"><button type="button" class="g-link" id="addWeekBtn">Add Week</button></span></div>
    ${weeks.length ? `<div class="g-card">${weekRows}</div><div class="g-foot">Tap a week to open its plan, edit, move or remove it.</div>` : emptyState('No weeks yet', 'Add a week, link it to one of your plans, and note what changes that week (e.g. "Deload: 60% volume").')}
    <div class="g-card g-actions" style="margin-top:28px">
      <button type="button" class="g-action" id="pinProgramBtn">${isPinned ? '✓ Current Program' : 'Set as Current Program'}</button>
      <button type="button" class="g-action" id="editProgramBtn">Edit Name and Goal</button>
      ${weeks.length ? `<button type="button" class="g-action" id="restartProgramBtn">Restart Program</button>` : ''}
    </div>
    <div class="g-card g-actions" style="margin-top:28px"><button type="button" class="g-action danger" id="deleteProgramBtn">Delete Program</button></div>
  `;

  document.getElementById('editProgramBtn').onclick = () => editProgramModal(program);
  document.getElementById('addWeekBtn').onclick = () => openWeekFormModal(program, null);
  document.getElementById('pinProgramBtn').onclick = () => {
    if (isPinned) { PinRepo.clearPin(); toast('No longer your current program'); }
    else { PinRepo.pinProgram(program.id); toast(`"${program.name}" is now your current program`); }
    requestRender();
  };
  document.getElementById('deleteProgramBtn').onclick = async () => {
    const ok = await confirmModal('Delete program', `Delete "${program.name}"? Its plans and their logged history stay intact.`, 'Delete');
    if (ok) { ProgramRepo.deleteProgram(program.id); pop(); toast('Program deleted'); }
  };
  const restartBtn = document.getElementById('restartProgramBtn');
  if (restartBtn) restartBtn.onclick = async () => {
    const ok = await confirmModal('Restart program', `Start "${program.name}" again from week 1? Your logged workouts and runs stay in your history.`, 'Restart', true);
    if (ok) { ProgramRepo.restartProgram(program.id); requestRender(); toast('Back to week 1'); }
  };
  $app.querySelectorAll('[data-skipweek]').forEach(b => b.addEventListener('click', async () => {
    const ok = await confirmModal('Skip week', 'Skip the rest of this week and move on to the next one?', 'Skip week', true);
    if (ok) { ProgramRepo.skipWeek(program.id, b.dataset.skipweek); requestRender(); }
  }));
  $app.querySelectorAll('[data-viewplan]').forEach(b => b.addEventListener('click', () => push({ type: 'planDetail', id: b.dataset.viewplan })));
  $app.querySelectorAll('[data-workout]').forEach(b => b.addEventListener('click', () => push({ type: 'workoutDetail', id: b.dataset.workout })));
  $app.querySelectorAll('[data-week]').forEach(b => b.addEventListener('click', () => openWeekActions(program, b.dataset.week, state)));
}

/** Tapping a week: one sheet with everything you can do with it. */
function openWeekActions(program, weekId, state) {
  const i = program.weeks.findIndex(w => w.id === weekId);
  const w = program.weeks[i];
  const ws = state.weeks[i];
  const root = openModal(`
    <div class="sheet-head"><span></span><h2>${esc(w.label)}</h2><button type="button" class="sheet-btn strong" id="waClose">Done</button></div>
    ${w.note ? `<div class="g-foot" style="margin:-6px 4px 12px">${esc(w.note)}</div>` : ''}
    <div class="g-card in-sheet g-actions">
      ${ws.plan ? `<button type="button" class="g-action" id="waOpen">Open Plan</button>` : ''}
      <button type="button" class="g-action" id="waEdit">Edit Week</button>
      ${ws.status === 'current' ? `<button type="button" class="g-action" id="waSkip">Skip This Week</button>` : ''}
      ${ws.status === 'skipped' ? `<button type="button" class="g-action" id="waUnskip">Undo Skip</button>` : ''}
      ${i > 0 ? `<button type="button" class="g-action" id="waUp">Move Up</button>` : ''}
      ${i < program.weeks.length - 1 ? `<button type="button" class="g-action" id="waDown">Move Down</button>` : ''}
    </div>
    <div class="g-card in-sheet g-actions" style="margin-top:16px"><button type="button" class="g-action danger" id="waRemove">Remove Week</button></div>
  `);
  const on = (id, fn) => { const el = root.querySelector('#' + id); if (el) el.onclick = fn; };
  on('waClose', closeModal);
  on('waOpen', () => { closeModal(); push({ type: 'planDetail', id: ws.plan.id }); });
  on('waEdit', () => { closeModal(); openWeekFormModal(program, w); });
  on('waSkip', () => { ProgramRepo.skipWeek(program.id, w.id); closeModal(); requestRender(); });
  on('waUnskip', () => { ProgramRepo.unskipWeek(program.id, w.id); closeModal(); requestRender(); });
  on('waUp', () => { ProgramRepo.moveWeek(program.id, w.id, -1); closeModal(); requestRender(); });
  on('waDown', () => { ProgramRepo.moveWeek(program.id, w.id, 1); closeModal(); requestRender(); });
  on('waRemove', async () => {
    closeModal();
    const ok = await confirmModal('Remove week', 'Remove this week from the program? The linked plan itself will not be deleted.', 'Remove');
    if (ok) { ProgramRepo.removeWeek(program.id, w.id); requestRender(); }
  });
}

export function openWeekFormModal(program, week) {
  const isEdit = !!week;
  const plans = PlanRepo.listPlans();
  const root = openModal(`
    <h2>${isEdit ? 'Edit Week' : 'Add Week'}</h2>
    <div class="field"><label>Label</label><input type="text" id="wkLabel" placeholder="e.g. Week 1" value="${isEdit ? esc(week.label) : `Week ${program.weeks.length + 1}`}" /></div>
    <div class="field"><label>Plan</label>
      <select id="wkPlan" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:11px 12px;color:var(--text);font-size:15px;">
        <option value="">- No plan -</option>
        ${plans.map(p => `<option value="${p.id}" ${isEdit && week.planId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
      </select>
    </div>
    <div class="field"><label>Note (optional)</label><input type="text" id="wkNote" placeholder="e.g. Deload: 60% volume, or +2.5kg on bench" value="${isEdit ? esc(week.note || '') : ''}" /></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Add Week'}</button>
    </div>
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const label = root.querySelector('#wkLabel').value.trim();
    if (!label) { toast('Give the week a label'); return; }
    const planId = root.querySelector('#wkPlan').value || null;
    const note = root.querySelector('#wkNote').value.trim();
    if (isEdit) ProgramRepo.updateWeek(program.id, week.id, { label, planId, note });
    else ProgramRepo.addWeekToProgram(program.id, { label, planId, note });
    closeModal(); requestRender();
  };
}
