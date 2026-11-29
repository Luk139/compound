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
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, emptyState } from '../helpers.js';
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
  const STATUS = {
    done: { color: 'green', chip: '<span class="chip c-green" style="margin-left:6px;vertical-align:middle;">✓ Done</span>' },
    skipped: { color: 'text-faint', chip: '<span class="chip c-muted" style="margin-left:6px;vertical-align:middle;">Skipped</span>' },
    current: { color: 'habit', chip: '<span class="chip c-habit" style="margin-left:6px;vertical-align:middle;">Current</span>' },
    upcoming: { color: 'habit', chip: '' },
  };

  const weekRows = weeks.map((w, i) => {
    const ws = state.weeks[i];
    const st = STATUS[ws.status];
    const plan = ws.plan;
    const isCurrent = ws.status === 'current';
    const showBar = ws.totalCount && ws.status !== 'skipped';
    const barPct = ws.daily ? Math.round((ws.daysDone / ws.daysTotal) * 100) : (ws.totalCount ? Math.round((ws.doneCount / ws.totalCount) * 100) : 0);
    const miniProgress = showBar ? `
      <div class="progress-bar" style="margin-top:10px;"><div class="progress-bar-fill" style="width:${barPct}%;"></div></div>
      <div class="card-sub" style="margin-top:4px;">${ws.daily ? `${ws.daysDone} / ${ws.daysTotal} days done` : `${ws.doneCount} / ${ws.totalCount} done`}</div>
    ` : '';
    return `
    <div class="card" style="border-left:3px solid var(--${st.color});${isCurrent ? 'outline:1.5px solid var(--habit);outline-offset:-1px;' : ''}${ws.status === 'skipped' ? 'opacity:.6;' : ''}">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(w.label)}${st.chip}</div>
          <div class="card-sub">${plan ? esc(plan.name) : 'No plan set'}</div>
        </div>
      </div>
      ${miniProgress}
      ${w.note ? `<p style="margin-top:8px;color:var(--text-dim);font-size:13px;line-height:1.4;">${esc(w.note)}</p>` : ''}
      <div class="btn-row">
        ${plan ? `<button class="btn primary small" data-viewplan="${plan.id}">${icon('play')} Open Plan</button>` : ''}
        ${isCurrent ? `<button class="btn ghost small" data-skipweek="${w.id}">Skip</button>` : ''}
        ${ws.status === 'skipped' ? `<button class="btn ghost small" data-unskipweek="${w.id}">Undo skip</button>` : ''}
        <button class="btn ghost small" data-editweek="${w.id}">${icon('edit')} Edit</button>
        <button class="btn ghost small" data-wkup="${w.id}" ${i === 0 ? 'disabled style="opacity:.3;"' : ''} aria-label="Move up">${icon('up')}</button>
        <button class="btn ghost small" data-wkdown="${w.id}" ${i === weeks.length - 1 ? 'disabled style="opacity:.3;"' : ''} aria-label="Move down">${icon('down')}</button>
        ${delBtn('Remove week', `data-removeweek="${w.id}" style="margin-left:auto;"`, { iconOnly: true })}
      </div>
    </div>
  `;
  }).join('');

  let progressHtml = '';
  if (weeks.length) {
    const pct = Math.round((state.finishedCount / weeks.length) * 100);
    const label = state.finished ? 'Finished' : `Week ${state.currentIndex + 1} of ${weeks.length}`;
    progressHtml = `
      <div class="progress-bar" style="margin-bottom:6px;"><div class="progress-bar-fill" style="width:${pct}%;"></div></div>
      <p class="card-sub" style="margin-bottom:14px;">${label} - ${state.finishedCount} / ${weeks.length} weeks done</p>
    `;
  }

  $app.innerHTML = `
    ${program.goal ? `<div class="card" style="margin-bottom:14px;"><div class="card-sub" style="text-transform:uppercase;letter-spacing:.04em;font-size:11px;">Goal</div><div style="margin-top:4px;">${esc(program.goal)}</div></div>` : ''}
    ${progressHtml}
    <div class="btn-row" style="margin-bottom:14px;">
      <button class="btn secondary small" id="editProgramBtn">${icon('edit')} Edit</button>
      <button class="btn ghost small" id="addWeekBtn">${icon('plus')} Add week</button>
      <button class="btn ${isPinned ? 'primary' : 'ghost'} small" id="pinProgramBtn">${isPinned ? '★ Current program' : '☆ Set as current'}</button>
      ${weeks.length ? `<button class="btn ghost small" id="restartProgramBtn">Restart</button>` : ''}
      ${delBtn('Delete', 'id="deleteProgramBtn" style="margin-left:auto;"')}
    </div>
    ${weeks.length ? weekRows : emptyState('No weeks yet', 'Add a week, link it to one of your plans, and note what changes that week (e.g. "Deload: 60% volume").')}
  `;

  document.getElementById('editProgramBtn').onclick = () => editProgramModal(program);
  document.getElementById('addWeekBtn').onclick = () => openWeekFormModal(program, null);
  document.getElementById('pinProgramBtn').onclick = () => {
    if (isPinned) { PinRepo.clearPin(); toast('No longer your current program'); }
    else { PinRepo.pinProgram(program.id); toast(`"${program.name}" set as your current program - Today's Workout will follow it`); }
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
  $app.querySelectorAll('[data-unskipweek]').forEach(b => b.addEventListener('click', () => { ProgramRepo.unskipWeek(program.id, b.dataset.unskipweek); requestRender(); }));
  $app.querySelectorAll('[data-viewplan]').forEach(b => b.addEventListener('click', () => push({ type: 'planDetail', id: b.dataset.viewplan })));
  $app.querySelectorAll('[data-editweek]').forEach(b => b.addEventListener('click', () => {
    const w = program.weeks.find(x => x.id === b.dataset.editweek);
    openWeekFormModal(program, w);
  }));
  $app.querySelectorAll('[data-wkup]').forEach(b => b.addEventListener('click', () => { ProgramRepo.moveWeek(program.id, b.dataset.wkup, -1); requestRender(); }));
  $app.querySelectorAll('[data-wkdown]').forEach(b => b.addEventListener('click', () => { ProgramRepo.moveWeek(program.id, b.dataset.wkdown, 1); requestRender(); }));
  $app.querySelectorAll('[data-removeweek]').forEach(b => b.addEventListener('click', async () => {
    const ok = await confirmModal('Remove week', 'Remove this week from the program? The linked plan itself will not be deleted.', 'Remove');
    if (ok) { ProgramRepo.removeWeek(program.id, b.dataset.removeweek); requestRender(); }
  }));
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
