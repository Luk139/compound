/**
 * screens/weight.js
 * ------------------------------------------------------------------
 * Simple bodyweight logging - a date + a number. One entry per date
 * (logging again on the same day overwrites it). Reached only via
 * the Home screen's grid (not a bottom tab), so this always has a
 * back arrow back to Home.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, emptyState } from '../helpers.js';
import { pop } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as WeightRepo from '../../data/weightRepository.js';
import { todayStr } from '../../data/storage.js';

export function renderWeightRoot() {
  setTopbar({ title: 'Weight', back: pop, action: () => openLogWeightModal() });
  const entries = WeightRepo.listWeightEntries().slice().reverse(); // most recent first
  if (!entries.length) {
    $app.innerHTML = emptyState('No weight logged yet', 'Tap + to log today\'s weight.');
    return;
  }
  $app.innerHTML = entries.map((w, i) => {
    const prev = entries[i + 1]; // next in array = chronologically earlier, since we reversed
    const delta = prev ? +(w.weightKg - prev.weightKg).toFixed(1) : null;
    const deltaLabel = delta == null ? '' : delta === 0 ? '±0' : (delta > 0 ? `+${delta}` : `${delta}`);
    return `
    <div class="card card-tap" data-id="${w.id}" style="border-left:3px solid var(--wk2);">
      <div>
        <div class="card-title">${w.weightKg} kg</div>
        <div class="card-sub">${esc(w.date)}${deltaLabel ? ` · ${deltaLabel} kg vs previous` : ''}</div>
      </div>
    </div>`;
  }).join('');
  $app.querySelectorAll('[data-id]').forEach(el => el.addEventListener('click', () => {
    const entry = entries.find(w => w.id === el.dataset.id);
    openLogWeightModal(entry);
  }));
}

export function openLogWeightModal(existing) {
  const root = openModal(`
    <h2>${existing ? 'Edit Weight' : 'Log Weight'}</h2>
    <div class="field"><label>Date</label><input type="date" id="wgtDate" value="${existing ? existing.date : todayStr()}" /></div>
    <div class="field"><label>Weight (kg)</label><input type="number" step="0.1" inputmode="decimal" id="wgtValue" placeholder="e.g. 87.5" value="${existing ? existing.weightKg : ''}" style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);width:100%;" /></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">Save</button>
    </div>
    ${existing ? `${delBtn('Delete', 'id="delBtn" style="margin-top:14px;"', { block: true })}` : ''}
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const date = root.querySelector('#wgtDate').value || todayStr();
    const val = parseFloat(root.querySelector('#wgtValue').value);
    if (!val || val <= 0) { toast('Enter a weight'); return; }
    WeightRepo.logWeight(date, val);
    closeModal(); requestRender();
    toast('Weight logged');
  };
  if (existing) {
    root.querySelector('#delBtn').onclick = async () => {
      const ok = await confirmModal('Delete entry', `Delete the ${existing.weightKg}kg entry from ${existing.date}?`, 'Delete');
      if (ok) { WeightRepo.deleteWeightEntry(existing.id); closeModal(); requestRender(); toast('Entry deleted'); }
    };
  }
}
