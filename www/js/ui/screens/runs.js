/**
 * screens/runs.js
 * ------------------------------------------------------------------
 * Two related things live here:
 *   - Logged runs (the Runs tab, run detail, and the Log Run form)
 *     - usually filled in by hand from Strava/Polar after the run.
 *   - Run Templates (a "Run" as a reusable plan item - name + goal,
 *     no exercises). Starting one just pre-fills the Log Run form
 *     via startRunTemplate(), carrying the runTemplateId along so
 *     program-linked plans can later tell whether it's been done.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, colorChipClass, COLORS, COLOR_NAMES, toast, openModal, closeModal, confirmModal, setTopbar, formatDateLong, emptyState } from '../helpers.js';
import { push, pop, popToRoot } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as RunRepo from '../../data/runRepository.js';
import { todayStr } from '../../data/storage.js';
import { runAutoTrackChecks } from '../../data/habitAutoTrack.js';

export function renderRunsRoot() {
  setTopbar({ title: 'Runs', action: () => openRunFormModal(null) });
  const runs = RunRepo.listRuns();
  if (!runs.length) {
    $app.innerHTML = emptyState('No runs logged yet', 'Log distance and pace from Strava after each run.');
    return;
  }
  $app.innerHTML = runs.map(r => `
    <div class="card card-tap" data-open="${r.id}" style="border-left:3px solid var(--green);">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(r.distance)}&nbsp;km${r.pace ? ` &middot; ${esc(r.pace)}/km` : ''}</div>
          <div class="card-sub">${formatDateLong(r.date)}</div>
          ${r.structure ? `<div class="card-sub">${esc(r.structure)}</div>` : ''}
          ${r.notes ? `<div class="card-sub">${esc(r.notes)}</div>` : ''}
        </div>
        <span class="chip c-green">Run</span>
      </div>
    </div>
  `).join('');
  $app.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => {
    push({ type: 'runDetail', id: el.dataset.open, back: 'runs' });
  }));
}

export function openRunFormModal(run) {
  const isEdit = !!(run && run.id);
  const root = openModal(`
    <h2>${isEdit ? 'Edit Run' : 'Log Run'}</h2>
    <div class="field"><label>Date</label><input type="date" id="runDate" value="${run && run.date ? run.date : todayStr()}" /></div>
    <div class="field"><label>Distance (km)</label><input type="number" inputmode="decimal" id="runDistance" placeholder="5.2" value="${run && run.distance ? esc(run.distance) : ''}" /></div>
    <div class="field"><label>Pace (min/km)</label><input type="text" inputmode="decimal" id="runPace" placeholder="5:30" value="${run && run.pace ? esc(run.pace) : ''}" /></div>
    <div class="field"><label>Structure (optional)</label><input type="text" id="runStructure" placeholder="e.g. 6x400m @ 1:45" value="${run && run.structure ? esc(run.structure) : ''}" /></div>
    <div class="field"><label>Notes</label><input type="text" id="runNotes" placeholder="felt easy, humid…" value="${run && run.notes ? esc(run.notes) : ''}" /></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Log Run'}</button>
    </div>
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const date = root.querySelector('#runDate').value;
    const distance = root.querySelector('#runDistance').value.trim();
    const pace = root.querySelector('#runPace').value.trim();
    const structure = root.querySelector('#runStructure').value.trim();
    const notes = root.querySelector('#runNotes').value.trim();
    if (!date || !distance) { toast('Enter a date and distance'); return; }
    RunRepo.saveRun({ id: isEdit ? run.id : undefined, date, distance, pace, structure, notes, runTemplateId: run ? run.runTemplateId : undefined });
    closeModal();
    requestRender();
    toast(isEdit ? 'Run updated' : 'Run logged 🏃');
    if (!isEdit) runAutoTrackChecks().then(names => { if (names.length) { requestRender(); toast(`Auto-ticked: ${names.join(', ')}`); } });
  };
  setTimeout(() => root.querySelector('#runDistance').focus(), 50);
}

// ---- run templates: a "Run" as a reusable plan item (name + goal, no exercises) ----

export function openRunTemplateFormModal(rt) {
  const isEdit = !!rt;
  const root = openModal(`
    <h2>${isEdit ? 'Edit Run' : 'New Run'}</h2>
    <div class="field"><label>Name</label><input type="text" id="rtName" placeholder="e.g. Tempo Run" value="${isEdit ? esc(rt.name) : ''}" /></div>
    <div class="field"><label>Goal (optional)</label><input type="text" id="rtGoal" placeholder="e.g. 5k under 23 min" value="${isEdit ? esc(rt.goal || '') : ''}" /></div>
    <div class="field"><label>Color tag</label>
      <div class="btn-row" id="colorPicker">
        ${COLORS.map(c => `<button type="button" class="chip ${colorChipClass(c)}" data-color="${c}" style="opacity:${(rt ? rt.color : 'rust') === c ? '1' : '.4'};border:2px solid ${(rt ? rt.color : 'rust') === c ? '#fff3' : 'transparent'};">${COLOR_NAMES[c]}</button>`).join('')}
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Create Run'}</button>
    </div>
  `);
  let color = rt ? rt.color : 'rust';
  root.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => {
    color = b.dataset.color;
    root.querySelectorAll('[data-color]').forEach(x => {
      x.style.opacity = x.dataset.color === color ? '1' : '.4';
      x.style.border = '2px solid ' + (x.dataset.color === color ? '#fff3' : 'transparent');
    });
  }));
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const name = root.querySelector('#rtName').value.trim();
    if (!name) { toast('Give the run a name'); return; }
    const goal = root.querySelector('#rtGoal').value.trim();
    if (isEdit) RunRepo.updateRunTemplate(rt.id, { name, goal, color });
    else RunRepo.createRunTemplate(name, goal, color);
    closeModal(); requestRender();
    toast(isEdit ? 'Run updated' : 'Run created');
  };
}

export function startRunTemplate(id) {
  const rt = RunRepo.getRunTemplate(id);
  if (!rt) return;
  openRunFormModal({ date: todayStr(), distance: '', pace: '', notes: rt.goal ? `${rt.name} - Goal: ${rt.goal}` : rt.name, runTemplateId: rt.id });
}

export function renderRunDetail(id, backTo) {
  const r = RunRepo.getRun(id);
  if (!r) { popToRoot(); return; }
  setTopbar({ title: 'Run', back: pop });
  $app.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(r.distance)}&nbsp;km${r.pace ? ` &middot; ${esc(r.pace)}/km` : ''}</div>
          <div class="card-sub">${formatDateLong(r.date)}</div>
        </div>
        <span class="chip c-green">Run</span>
      </div>
      ${r.structure ? `<p style="margin-top:12px;color:var(--text);font-size:14px;font-family:var(--font-mono);">${esc(r.structure)}</p>` : ''}
      ${r.notes ? `<p style="margin-top:12px;color:var(--text-dim);font-size:14px;line-height:1.5;">${esc(r.notes)}</p>` : ''}
    </div>
    <div class="btn-row">
      <button class="btn secondary small" id="editRunBtn">${icon('edit')} Edit</button>
      ${delBtn('Delete', 'id="delRunBtn"')}
    </div>
  `;
  document.getElementById('editRunBtn').onclick = () => openRunFormModal(r);
  document.getElementById('delRunBtn').onclick = async () => {
    const ok = await confirmModal('Delete run', 'Delete this run log? This can\'t be undone.', 'Delete');
    if (ok) { RunRepo.deleteRun(r.id); pop(); toast('Run deleted'); }
  };
}
