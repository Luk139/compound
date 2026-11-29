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
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, emptyState, largeTitle } from '../helpers.js';
import { pop } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as WeightRepo from '../../data/weightRepository.js';
import { todayStr } from '../../data/storage.js';

const RANGES = [['W', 7], ['M', 30], ['6M', 182], ['Y', 365], ['All', null]];
let weightRange = 'All';

function fmtDay(ds, withYear) {
  return new Date(ds + 'T00:00:00').toLocaleDateString('en-GB', withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
}

/** Points with a soft line, y-axis labels on the right (like Apple Health). */
function weightChart(entries) {
  if (entries.length < 2) return `<div class="g-foot" style="margin:14px 4px">Log a second weight to see a trend.</div>`;
  const W = 360, H = 190, padL = 10, padR = 38, top = 12, bottom = 24;
  const vals = entries.map(e => e.weightKg);
  let lo = Math.floor(Math.min(...vals)) - 0.5, hi = Math.ceil(Math.max(...vals)) + 0.5;
  if (hi - lo < 2) { lo -= 0.5; hi += 0.5; }
  const t0 = new Date(entries[0].date + 'T00:00:00').getTime(), t1 = new Date(entries[entries.length - 1].date + 'T00:00:00').getTime();
  const x = d => padL + ((new Date(d + 'T00:00:00').getTime() - t0) / Math.max(1, t1 - t0)) * (W - padL - padR);
  const y = v => top + ((hi - v) / (hi - lo)) * (H - top - bottom);
  const step = (hi - lo) > 6 ? 2 : 1;
  let grid = '';
  for (let g = Math.ceil(lo); g <= hi; g += step) grid += `<line x1="${padL}" x2="${W - padR + 4}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}" stroke="var(--g-card-2)" stroke-dasharray="2 3"/><text x="${W - padR + 8}" y="${(y(g) + 4).toFixed(1)}" fill="var(--g-dim)" font-size="11">${g}</text>`;
  const line = 'M' + entries.map(e => `${x(e.date).toFixed(1)} ${y(e.weightKg).toFixed(1)}`).join(' L');
  const dots = entries.map(e => `<circle cx="${x(e.date).toFixed(1)}" cy="${y(e.weightKg).toFixed(1)}" r="4.5" fill="var(--habit)"/>`).join('');
  const lbl = [entries[0], entries[entries.length - 1]].map((e, i) => `<text x="${x(e.date).toFixed(1)}" y="${H - 6}" fill="var(--g-dim)" font-size="11" text-anchor="${i ? 'end' : 'start'}">${fmtDay(e.date)}</text>`).join('');
  return `<svg class="wt-chart" viewBox="0 0 ${W} ${H}" width="100%">${grid}<path d="${line}" fill="none" stroke="var(--habit)" stroke-opacity=".5" stroke-width="2"/>${dots}${lbl}</svg>`;
}

export function renderWeightRoot() {
  setTopbar({ title: 'Weight', back: pop, action: () => openLogWeightModal() });
  const all = WeightRepo.listWeightEntries(); // oldest first
  if (!all.length) {
    $app.innerHTML = largeTitle('Weight') + emptyState('No weight logged yet', 'Tap + to log today\'s weight.');
    return;
  }
  const days = (RANGES.find(r => r[0] === weightRange) || RANGES[4])[1];
  const cutoff = days ? new Date(Date.now() - days * 86400000).toISOString().slice(0, 10) : '';
  let entries = all.filter(e => e.date >= cutoff);
  const emptyRange = !entries.length;
  if (emptyRange) entries = all.slice(-1);
  const avg = Math.round((entries.reduce((a, e) => a + e.weightKg, 0) / entries.length) * 10) / 10;
  const latest = all[all.length - 1];
  const first = entries[0];
  const delta = Math.round((latest.weightKg - first.weightKg) * 10) / 10;
  const range = entries.length > 1 ? `${fmtDay(entries[0].date)} – ${fmtDay(entries[entries.length - 1].date, true)}` : fmtDay(entries[0].date, true);
  const daysSince = Math.round((new Date(todayStr() + 'T00:00:00') - new Date(latest.date + 'T00:00:00')) / 86400000);

  $app.innerHTML = `
    ${largeTitle('Weight')}
    <div class="g-seg">${RANGES.map(([k]) => `<button type="button" data-range="${k}" class="${k === weightRange ? 'on' : ''}">${k}</button>`).join('')}</div>
    <div class="wt-avg"><small>${emptyRange ? 'NOTHING IN THIS RANGE · LAST ENTRY' : 'AVERAGE'}</small><b>${avg} <span>kg</span></b><small class="wt-range">${range}</small></div>
    ${weightChart(entries)}
    <div class="g-card wt-latest"><div class="g-row"><span class="g-grow"><small class="g-sub" style="margin:0 0 2px">Latest</small><b>${latest.weightKg} kg</b></span>
      ${entries.length > 1 && delta !== 0 ? `<span class="wt-delta ${delta < 0 ? 'down' : 'up'}">${delta > 0 ? '+' : '−'}${Math.abs(delta)} kg<small>since ${fmtDay(first.date)}</small></span>` : ''}</div></div>
    ${daysSince > 14 ? `<div class="g-foot">Nothing logged in ${daysSince} days. Tap + to log today's weight.</div>` : ''}
    <div class="g-label">All entries</div>
    <div class="g-card">${all.slice().reverse().map(w => `<div class="g-row tap" data-id="${w.id}"><span class="g-grow">${w.weightKg} kg</span><span class="g-val">${fmtDay(w.date, true)}</span></div>`).join('')}</div>
  `;
  $app.querySelectorAll('[data-range]').forEach(b => b.addEventListener('click', () => { weightRange = b.dataset.range; requestRender(); }));
  $app.querySelectorAll('[data-id]').forEach(el => el.addEventListener('click', () => {
    openLogWeightModal(all.find(w => w.id === el.dataset.id));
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
