/**
 * screens/food.js
 * ------------------------------------------------------------------
 * A Google-Keep-style daily food log: the text is what matters, one
 * plain note per entry. Calories/protein/carbs/fat are optional
 * fields on the same note - nothing is required beyond the text.
 * Optional AI macro estimate (Gemini / GPT / Ollama, set up in
 * Settings, see data/macroAI.js) fills the four fields from the text.
 *
 * Reached only via the Home screen's grid (not a bottom tab), so
 * this always has a back arrow back to Home.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, formatDateLong, emptyState } from '../helpers.js';
import { pop } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as FoodRepo from '../../data/foodNoteRepository.js';
import { todayStr } from '../../data/storage.js';
import * as AI from '../../data/macroAI.js';
import * as FoodAI from '../../data/foodAI.js';
import { mergeFoodNote } from '../../data/syncMerge.js';
import { push } from '../../state/navigation.js';

function macroChips(n) {
  const parts = [];
  if (n.calories != null) parts.push(`${n.calories} kcal`);
  if (n.protein != null) parts.push(`${n.protein}g protein`);
  if (n.carbs != null) parts.push(`${n.carbs}g carbs`);
  if (n.fat != null) parts.push(`${n.fat}g fat`);
  return parts;
}

export function renderFoodRoot() {
  setTopbar({ title: 'Food', action: () => {
    const existing = FoodRepo.foodNotesByDate(todayStr())[0];
    openFoodNoteModal(existing || null);
  } });
  const notes = FoodRepo.listFoodNotes();
  if (!notes.length) {
    $app.innerHTML = emptyState('No food notes yet', 'Jot down what you ate - macros are optional, add them only if you want to.');
    return;
  }
  $app.innerHTML = notes.map(n => {
    const chips = macroChips(n);
    return `
    <div class="card card-tap" data-open="${n.id}" style="margin-bottom:8px;">
      <div class="card-sub">${formatDateLong(n.date)}</div>
      <div style="margin-top:4px;white-space:pre-wrap;">${esc(n.text)}</div>
      ${chips.length ? `<div class="chip-row" style="margin-top:8px;">${chips.map(c => `<span class="chip outline">${esc(c)}</span>`).join('')}</div>` : ''}
    </div>`;
  }).join('');
  $app.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => openFoodNoteModal(FoodRepo.getFoodNote(el.dataset.open))));
}

export function openFoodNoteModal(note) {
  const isEdit = !!note;
  const mode = AI.getFoodMode(); // 'text' | 'manual' | 'ai', chosen in Settings › Food
  const root = openModal(`
    <h2>${isEdit ? 'Edit Note' : 'New Food Note'}</h2>
    <div class="field"><label>Date</label><input type="date" id="fnDate" value="${isEdit ? note.date : todayStr()}" /></div>
    <div class="field"><label>What did you eat?</label><textarea id="fnText" rows="8" placeholder="e.g. eggs and toast for breakfast, chicken and rice for lunch...">${isEdit ? esc(note.text) : ''}</textarea></div>
    ${mode === 'ai' ? `<div class="ai-est">${AI.aiReady()
      ? `<span class="hf-hint" id="aiEstOut">${isEdit && note.macrosManual ? 'You typed these numbers yourself, so the AI leaves them alone. <a id="aiRedo">Let AI estimate again</a>' : `Kcal and macros are estimated by ${esc(AI.aiLabel())} when you save, a few seconds later. Only new lines are estimated. Type numbers yourself to override.`}</span>`
      : `<span class="hf-hint">AI estimates aren't set up on this phone yet. <a id="aiSetup">Set up</a></span>`}</div>` : ''}
    <div class="field" ${mode === 'text' ? 'hidden' : ''}><label>Macros (optional)</label>
      <div style="display:flex;gap:8px;">
        <label class="mac-in"><span>kcal</span><input type="number" inputmode="numeric" id="fnCal" placeholder="kcal" value="${isEdit && note.calories != null ? note.calories : ''}" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);" /></label>
        <label class="mac-in"><span>protein g</span><input type="number" inputmode="numeric" id="fnProtein" placeholder="protein g" value="${isEdit && note.protein != null ? note.protein : ''}" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);" /></label>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <label class="mac-in"><span>carbs g</span><input type="number" inputmode="numeric" id="fnCarbs" placeholder="carbs g" value="${isEdit && note.carbs != null ? note.carbs : ''}" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);" /></label>
        <label class="mac-in"><span>fat g</span><input type="number" inputmode="numeric" id="fnFat" placeholder="fat g" value="${isEdit && note.fat != null ? note.fat : ''}" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:9px 10px;color:var(--text);" /></label>
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Add Note'}</button>
    </div>
    ${isEdit ? `${delBtn('Delete', 'id="delBtn" style="margin-top:14px;"', { block: true })}` : ''}
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  const setup = root.querySelector('#aiSetup');
  if (setup) setup.onclick = () => { closeModal(); push({ type: 'settings' }); };
  // AI mode: numbers the user types count as their own (the AI stops touching this note);
  // "Let AI estimate again" undoes that.
  const fields = ['#fnCal', '#fnProtein', '#fnCarbs', '#fnFat'];
  const openedVals = fields.map(f => root.querySelector(f).value);
  let redo = false;
  const redoLink = root.querySelector('#aiRedo');
  if (redoLink) redoLink.onclick = () => { redo = true; fields.forEach(f => { root.querySelector(f).value = ''; }); root.querySelector('#aiEstOut').textContent = 'The AI estimates all lines again when you save.'; };
  const opened = isEdit ? JSON.parse(JSON.stringify(note)) : null;
  root.querySelector('#saveBtn').onclick = () => {
    const text = root.querySelector('#fnText').value.trim();
    if (!text) { toast('Write something first'); return; }
    const date = root.querySelector('#fnDate').value || todayStr();
    const num = (sel) => { const v = root.querySelector(sel).value; return v === '' ? null : Number(v); };
    const typed = fields.some((f, k) => root.querySelector(f).value !== openedVals[k]) && fields.some(f => root.querySelector(f).value !== '');
    let edited = {
      id: isEdit ? note.id : undefined, date, text,
      calories: num('#fnCal'), protein: num('#fnProtein'), carbs: num('#fnCarbs'), fat: num('#fnFat'),
      aiLines: isEdit && !redo ? note.aiLines : undefined,
      macrosManual: redo ? false : (mode === 'ai' ? (typed || (isEdit && !!note.macrosManual)) : (isEdit && !!note.macrosManual)),
    };
    // the website added to this note while it was open here: keep both sets of changes
    const now = isEdit ? FoodRepo.getFoodNote(note.id) : null;
    if (opened && now && JSON.stringify(now) !== JSON.stringify(opened)) edited = { ...mergeFoodNote(opened, edited, now), aiLines: edited.aiLines, macrosManual: edited.macrosManual };
    const saved = FoodRepo.saveFoodNote(edited);
    closeModal(); requestRender();
    if (saved && mode === 'ai' && FoodAI.needsEstimate(saved)) autoEstimate(saved.id);
    else toast(isEdit ? 'Note updated' : 'Note added');
  };
  if (isEdit) {
    root.querySelector('#delBtn').onclick = async () => {
      const ok = await confirmModal('Delete note', 'Delete this food note?', 'Delete');
      if (ok) { FoodRepo.deleteFoodNote(note.id); closeModal(); requestRender(); toast('Note deleted'); }
    };
  }
}

/** Runs the AI for a note's new lines in the background and reports the running total. */
export function autoEstimate(noteId) {
  toast('Saved · estimating…');
  FoodAI.estimateNote(noteId).then(res => {
    requestRender();
    if (res) { const n = FoodRepo.getFoodNote(noteId); toast(FoodAI.resultLine(res, n && n.date === todayStr())); }
  }).catch(err => toast(`AI estimate failed: ${err.message} It's tried again later.`));
}
