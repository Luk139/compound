/**
 * screens/plans.js
 * ------------------------------------------------------------------
 * A Plan is a named, goal-having, ordered mix of Workouts and Runs
 * (see models/types.js Plan.itemOrder). This file also owns the
 * per-plan completion display (the green "✓ Done" badges and
 * progress bar) - which only activates when the plan is linked to
 * a Program week with a start date set (see screens/programs.js for
 * the date-range math that makes that possible).
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, colorChipClass, toast, openModal, closeModal, confirmModal, setTopbar, wireCheckRows, emptyState } from '../helpers.js';
import { push, pop, popToRoot } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as PlanRepo from '../../data/planRepository.js';
import * as WorkoutRepo from '../../data/workoutRepository.js';
import * as RunRepo from '../../data/runRepository.js';
import * as PinRepo from '../../data/pinRepository.js';
import { startWorkout } from './track.js';
import { startRunTemplate, openRunTemplateFormModal } from './runs.js';
import * as ProgramRepo from '../../data/programRepository.js';
import { sharePlan, importShareButtonHtml, wireImportShareButton } from './settings.js';
import { getHideProgramItems, setHideProgramItems } from '../../data/uiPreferences.js';

export function renderPlansRoot() {
  setTopbar({ title: 'Plans', action: openNewPlanModal });
  const allPlans = PlanRepo.listPlans();
  const hideProgramItems = getHideProgramItems();
  const plans = hideProgramItems ? allPlans.filter(p => !PlanRepo.isPlanPartOfAnyProgram(p.id)) : allPlans;
  const toggleRow = allPlans.length ? `
    <label class="filter-toggle-row" style="display:flex;align-items:center;gap:8px;padding:10px 0;">
      <input type="checkbox" id="hideProgramItemsToggle" ${hideProgramItems ? 'checked' : ''} />
      <span style="font-size:13px;color:var(--text-dim);">Hide plans that only belong to a program</span>
    </label>` : '';
  if (!plans.length) {
    $app.innerHTML = importShareButtonHtml('plan') + toggleRow + emptyState(
      hideProgramItems ? 'No standalone plans' : 'No plans yet',
      hideProgramItems ? 'Every plan you have is currently tied to a program - turn the filter off above to see them.' : 'Group your workouts into a plan, like Push / Pull / Legs.'
    );
    wireHideProgramToggle();
    wireImportShareButton('plan');
    return;
  }
  const html = plans.map(p => {
    const workouts = p.workoutIds.map(id => WorkoutRepo.getWorkout(id)).filter(Boolean);
    const runTemplates = (p.runTemplateIds || []).map(id => RunRepo.getRunTemplate(id)).filter(Boolean);
    const orderedItems = (p.itemOrder || []).map(it => it.type === 'workout' ? WorkoutRepo.getWorkout(it.id) : RunRepo.getRunTemplate(it.id)).filter(Boolean);
    const chips = orderedItems.map(it => `<span class="chip c-muted">${esc(it.name)}</span>`).join('');
    const pw = ProgramRepo.programWeekForPlan(p.id);
    const isPinnedPlan = PinRepo.getPinnedPlanId() === p.id;
    const isThisWeek = !!(pw && pw.isCurrent && PinRepo.getPinnedProgramId() === pw.program.id);
    const subParts = [];
    if (workouts.length) subParts.push(`${workouts.length} workout${workouts.length === 1 ? '' : 's'}`);
    if (runTemplates.length) subParts.push(`${runTemplates.length} run${runTemplates.length === 1 ? '' : 's'}`);
    return `
    <div class="card card-tap${isPinnedPlan || isThisWeek ? ' is-current' : ''}" data-plan="${p.id}">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(p.name)}</div>
          <div class="card-sub">${subParts.length ? subParts.join(', ') : '0 workouts'}</div>
        </div>
        ${isPinnedPlan ? '<span class="chip c-habit">Current</span>' : isThisWeek ? '<span class="chip c-habit">This week</span>' : ''}
      </div>
      ${chips ? `<div class="chip-row">${chips}</div>` : ''}
    </div>`;
  }).join('');
  $app.innerHTML = importShareButtonHtml('plan') + toggleRow + html;
  $app.querySelectorAll('[data-plan]').forEach(el => {
    el.addEventListener('click', () => push({ type: 'planDetail', id: el.dataset.plan }));
  });
  wireHideProgramToggle();
  wireImportShareButton('plan');
}

function wireHideProgramToggle() {
  const toggle = document.getElementById('hideProgramItemsToggle');
  if (toggle) toggle.onchange = () => { setHideProgramItems(toggle.checked); requestRender(); };
}

export function openNewPlanModal() {
  const workouts = WorkoutRepo.listWorkouts();
  const runTemplates = RunRepo.listRunTemplates();
  const root = openModal(`
    <h2>New Plan</h2>
    <div class="field"><label>Name</label><input type="text" id="planName" placeholder="e.g. Upper / Lower" /></div>
    <div class="field"><label>Goal (optional)</label><input type="text" id="planGoal" placeholder="e.g. Cut to 85kg by October" /></div>
    <div class="field"><label>Workouts</label>
      <div class="check-list" id="planWorkoutList">
        ${workouts.length ? workouts.map(w => `
          <label class="check-row" data-row="${w.id}">
            <input type="checkbox" value="${w.id}" />
            <span class="cr-name">${esc(w.name)}</span>
            <span class="swatch ${colorChipClass(w.color)}" title="${w.color}"></span>
          </label>`).join('') : '<div class="cr-empty">No workouts yet - create one in the Workouts tab first, or save this plan empty and add workouts later.</div>'}
      </div>
    </div>
    <div class="field"><label>Runs</label>
      <div class="check-list" id="planRunList">
        ${runTemplates.length ? runTemplates.map(r => `
          <label class="check-row" data-row="${r.id}">
            <input type="checkbox" value="${r.id}" />
            <span class="cr-name">${esc(r.name)}</span>
            <span class="swatch ${colorChipClass(r.color)}" title="${r.color}"></span>
          </label>`).join('') : '<div class="cr-empty">No runs yet - create one in the Workouts tab first, or save this plan empty and add runs later.</div>'}
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">Create Plan</button>
    </div>
  `);
  wireCheckRows(root);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const name = root.querySelector('#planName').value.trim();
    if (!name) { toast('Give the plan a name'); return; }
    const goal = root.querySelector('#planGoal').value.trim();
    const workoutIds = [...root.querySelectorAll('#planWorkoutList input:checked')].map(i => i.value);
    const runTemplateIds = [...root.querySelectorAll('#planRunList input:checked')].map(i => i.value);
    PlanRepo.createPlan(name, workoutIds, runTemplateIds, goal);
    closeModal();
    requestRender();
    toast('Plan created');
  };
}

export function renderPlanDetail(id) {
  const plan = PlanRepo.getPlan(id);
  if (!plan) { popToRoot(); return; }
  setTopbar({ title: plan.name, back: pop });
  // one combined, ordered list so workouts and runs can be interleaved (Push, Pull, Run, Legs, Push, Run...)
  const items = (plan.itemOrder || []).map(it => {
    if (it.type === 'workout') { const w = WorkoutRepo.getWorkout(it.id); return w ? { type: 'workout', data: w } : null; }
    const r = RunRepo.getRunTemplate(it.id); return r ? { type: 'run', data: r } : null;
  }).filter(Boolean);
  // completion badges only make sense for a program week (a one-time thing to check off) -
  // never for a standalone recurring plan, where you just do it again next cycle. Done-ness
  // comes from the program's own progress (which logs counted for which week), not dates.
  const progWeek = PlanRepo.isPlanPartOfAnyProgram(plan.id) ? ProgramRepo.programWeekForPlan(plan.id) : null;
  const ws = progWeek ? progWeek.ws : null;
  const trackDone = !!ws;
  // ws.items/doneFlags are in plan order, same as items here (both skip deleted workouts/runs)
  const doneFlags = items.map((_, i) => !!(ws && ws.doneFlags[i]));
  const isItemDone = (item) => doneFlags[items.indexOf(item)];
  const doneCount = doneFlags.filter(Boolean).length;
  const currentItemIndex = trackDone && progWeek.isCurrent ? doneFlags.findIndex(d => !d) : -1;
  const isPinnedPlan = PinRepo.getPinnedPlanId() === plan.id;

  const rows = items.map((item, i) => {
    const upDown = `
      <button class="btn ghost small" data-up="${item.type}|${item.data.id}" ${i === 0 ? 'disabled style="opacity:.3;"' : ''} aria-label="Move up">${icon('up')}</button>
      <button class="btn ghost small" data-down="${item.type}|${item.data.id}" ${i === items.length - 1 ? 'disabled style="opacity:.3;"' : ''} aria-label="Move down">${icon('down')}</button>`;
    const isDone = trackDone && isItemDone(item);
    const isCurrentItem = trackDone && i === currentItemIndex;
    const doneBadge = isDone ? ' <span class="chip c-green" style="margin-left:6px;vertical-align:middle;">✓ Done</span>' : '';
    // Inside a program week, status (done / up next / not yet) matters more than the workout's own
    // color - too many different accent colors at once makes it hard to tell at a glance what's
    // actually done. Outside a program, the item's own color is more useful, so keep that.
    const accentColor = trackDone ? (isDone ? 'green' : 'habit') : null;
    const outlineStyle = isDone ? 'outline:1.5px solid var(--green);outline-offset:-1px;' : (isCurrentItem ? 'outline:1.5px solid var(--habit);outline-offset:-1px;' : '');
    if (item.type === 'workout') {
      const w = item.data;
      return `
      <div class="card" style="border-left:3px solid var(--${accentColor || w.color});${outlineStyle}">
        <div class="card-row">
          <div>
            <div class="card-title">${esc(w.name)}${doneBadge}</div>
            <div class="card-sub">${w.exerciseIds.length} exercise${w.exerciseIds.length === 1 ? '' : 's'}</div>
          </div>
          <span class="swatch ${colorChipClass(w.color)}" title="${w.color}"></span>
        </div>
        <div class="btn-row">
          <button class="btn primary small" data-start="${w.id}">${icon('play')} Start</button>
          <button class="btn ghost small" data-open="${w.id}">Details</button>
          ${upDown}
          ${delBtn('Remove from plan', `data-remove="${w.id}" style="margin-left:auto;"`, { iconOnly: true })}
        </div>
      </div>`;
    }
    const r = item.data;
    return `
      <div class="card" style="border-left:3px solid var(--${accentColor || r.color});${outlineStyle}">
        <div class="card-row">
          <div>
            <div class="card-title">${esc(r.name)}${doneBadge}</div>
            <div class="card-sub">${r.goal ? esc(r.goal) : 'Run'}</div>
          </div>
          <span class="swatch ${colorChipClass(r.color)}" title="${r.color}"></span>
        </div>
        <div class="btn-row">
          <button class="btn primary small" data-startrun="${r.id}">${icon('play')} Start</button>
          <button class="btn ghost small" data-editrun="${r.id}">${icon('edit')} Edit</button>
          ${upDown}
          ${delBtn('Remove from plan', `data-removerun="${r.id}" style="margin-left:auto;"`, { iconOnly: true })}
        </div>
      </div>`;
  }).join('');

  $app.innerHTML = `
    ${plan.goal ? `<div class="card" style="margin-bottom:14px;"><div class="card-sub" style="text-transform:uppercase;letter-spacing:.04em;font-size:11px;">Goal</div><div style="margin-top:4px;">${esc(plan.goal)}</div></div>` : ''}
    ${trackDone && items.length ? `
      <p class="card-sub" style="margin-bottom:6px;">${esc(progWeek.program.name)} - ${esc(ws.week.label)}${ws.status === 'skipped' ? ' (skipped)' : ''}</p>
      <div class="progress-bar" style="margin-bottom:6px;"><div class="progress-bar-fill" style="width:${Math.round((doneCount / items.length) * 100)}%;"></div></div>
      <p class="card-sub" style="margin-bottom:14px;">${doneCount} / ${items.length} done${ws.daily ? ' today' : ''}</p>
    ` : ''}
    <div class="btn-row" style="margin-bottom:14px;">
      <button class="btn secondary small" id="renameBtn">${icon('edit')} Edit</button>
      <button class="btn secondary small" id="shareBtn">${icon('upload')} Share</button>
      <button class="btn ghost small" id="addWorkoutBtn">${icon('plus')} Add workout</button>
      <button class="btn ghost small" id="addRunBtn">${icon('plus')} Add run</button>
      ${!progWeek ? `<button class="btn ${isPinnedPlan ? 'primary' : 'ghost'} small" id="pinPlanBtn">${isPinnedPlan ? '★ Current plan' : '☆ Set as current'}</button>` : ''}
      ${delBtn('Delete', 'id="deletePlanBtn" style="margin-left:auto;"')}
    </div>
    ${items.length ? rows : emptyState('No workouts or runs in this plan', 'Add an existing one, or create a new workout/run from the Workouts tab.')}
  `;

  if (!progWeek) {
    document.getElementById('pinPlanBtn').onclick = () => {
      if (isPinnedPlan) { PinRepo.clearPin(); toast('No longer your current plan'); }
      else { PinRepo.pinPlan(plan.id); toast(`"${plan.name}" set as your current plan - Today's Workout will cycle through it`); }
      requestRender();
    };
  }
  $app.querySelectorAll('[data-start]').forEach(b => b.addEventListener('click', () => startWorkout(b.dataset.start)));
  $app.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => push({ type: 'workoutDetail', id: b.dataset.open })));
  $app.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', async () => {
    const ok = await confirmModal('Remove workout', 'Remove this workout from the plan? The workout itself will not be deleted.', 'Remove');
    if (ok) { PlanRepo.removeWorkoutFromPlan(plan.id, b.dataset.remove); requestRender(); }
  }));
  $app.querySelectorAll('[data-startrun]').forEach(b => b.addEventListener('click', () => startRunTemplate(b.dataset.startrun)));
  $app.querySelectorAll('[data-editrun]').forEach(b => b.addEventListener('click', () => openRunTemplateFormModal(RunRepo.getRunTemplate(b.dataset.editrun))));
  $app.querySelectorAll('[data-removerun]').forEach(b => b.addEventListener('click', async () => {
    const ok = await confirmModal('Remove run', 'Remove this run from the plan? It will not be deleted.', 'Remove');
    if (ok) { PlanRepo.removeRunTemplateFromPlan(plan.id, b.dataset.removerun); requestRender(); }
  }));
  $app.querySelectorAll('[data-up]').forEach(b => b.addEventListener('click', () => {
    const [type, itemId] = b.dataset.up.split('|');
    PlanRepo.moveItemInPlan(plan.id, type, itemId, -1); requestRender();
  }));
  $app.querySelectorAll('[data-down]').forEach(b => b.addEventListener('click', () => {
    const [type, itemId] = b.dataset.down.split('|');
    PlanRepo.moveItemInPlan(plan.id, type, itemId, 1); requestRender();
  }));
  document.getElementById('renameBtn').onclick = () => renamePlanModal(plan);
  document.getElementById('shareBtn').onclick = () => sharePlan(plan.id);
  document.getElementById('deletePlanBtn').onclick = async () => {
    const ok = await confirmModal('Delete plan', `Delete "${plan.name}"? Workouts, runs, and their logged history stay intact.`, 'Delete');
    if (ok) { PlanRepo.deletePlan(plan.id); pop(); toast('Plan deleted'); }
  };
  document.getElementById('addWorkoutBtn').onclick = () => addWorkoutToPlanModal(plan);
  document.getElementById('addRunBtn').onclick = () => addRunTemplateToPlanModal(plan);
}

export function renamePlanModal(plan) {
  const root = openModal(`
    <h2>Edit Plan</h2>
    <div class="field"><label>Name</label><input type="text" id="nm" value="${esc(plan.name)}" /></div>
    <div class="field"><label>Goal (optional)</label><input type="text" id="gl" placeholder="e.g. Cut to 85kg by October" value="${esc(plan.goal || '')}" /></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">Save</button>
    </div>
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const v = root.querySelector('#nm').value.trim();
    if (!v) { toast('Name can\'t be empty'); return; }
    const goal = root.querySelector('#gl').value.trim();
    PlanRepo.updatePlan(plan.id, { name: v, goal });
    closeModal(); requestRender();
  };
}

export function addWorkoutToPlanModal(plan) {
  const workouts = WorkoutRepo.listWorkouts().filter(w => !plan.workoutIds.includes(w.id));
  const root = openModal(`
    <h2>Add Workout</h2>
    <div class="check-list">
      ${workouts.length ? workouts.map(w => `
        <label class="check-row" data-row="${w.id}">
          <input type="checkbox" value="${w.id}" />
          <span class="cr-name">${esc(w.name)}</span>
          <span class="swatch ${colorChipClass(w.color)}" title="${w.color}"></span>
        </label>`).join('') : '<div class="cr-empty">All workouts are already in this plan.</div>'}
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">Add</button>
    </div>
  `);
  wireCheckRows(root);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const ids = [...root.querySelectorAll('.check-list input:checked')].map(i => i.value);
    ids.forEach(id => PlanRepo.addWorkoutToPlan(plan.id, id));
    closeModal(); requestRender();
  };
}

export function addRunTemplateToPlanModal(plan) {
  const runTemplates = RunRepo.listRunTemplates().filter(r => !(plan.runTemplateIds || []).includes(r.id));
  const root = openModal(`
    <h2>Add Run</h2>
    <div class="check-list">
      ${runTemplates.length ? runTemplates.map(r => `
        <label class="check-row" data-row="${r.id}">
          <input type="checkbox" value="${r.id}" />
          <span class="cr-name">${esc(r.name)}</span>
          <span class="swatch ${colorChipClass(r.color)}" title="${r.color}"></span>
        </label>`).join('') : '<div class="cr-empty">No runs yet - create one from the Workouts tab, or all are already in this plan.</div>'}
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">Add</button>
    </div>
  `);
  wireCheckRows(root);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const ids = [...root.querySelectorAll('.check-list input:checked')].map(i => i.value);
    ids.forEach(id => PlanRepo.addRunTemplateToPlan(plan.id, id));
    closeModal(); requestRender();
  };
}
