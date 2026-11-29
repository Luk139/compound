/**
 * screens/track.js
 * ------------------------------------------------------------------
 * The live, in-progress workout session. This is the one screen
 * that mutates its own state on every keystroke rather than going
 * through a repository call per change - trackState is built up
 * locally (see state/trackState.js) and only turns into a real
 * Session (data/sessionRepository.js) once you hit Finish. It's
 * auto-saved as a draft (data/draftRepository.js) on every change
 * so leaving mid-session never loses progress.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, wireCheckRows, wireExerciseSearch, findExistingExercise } from '../helpers.js';
import { push, pop, popToRoot } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import { trackStateBox } from '../../state/trackState.js';
import * as WorkoutRepo from '../../data/workoutRepository.js';
import * as ExerciseRepo from '../../data/exerciseRepository.js';
import * as SessionRepo from '../../data/sessionRepository.js';
import * as DraftRepo from '../../data/draftRepository.js';
import { todayStr } from '../../data/storage.js';

export function emptySetRows(count) {
  const rows = [];
  for (let i = 0; i < Math.max(count, 1); i++) rows.push({ reps: '', weight: '', notes: '' });
  return rows;
}

export function repRangePlaceholder(target) {
  if (!target) return '10';
  if (target.repsMin && target.repsMax) return `${target.repsMin}-${target.repsMax}`;
  if (target.repsMin) return `${target.repsMin}+`;
  if (target.repsMax) return `≤${target.repsMax}`;
  return '10';
}

export function saveDraft() {
  if (trackStateBox.current) DraftRepo.saveDraft(trackStateBox.current);
}

export function workoutProgress() {
  let filled = 0, total = 0;
  Object.values(trackStateBox.current.entries).forEach(e => {
    const target = e.target && e.target.sets ? e.target.sets : e.sets.length;
    total += target;
    filled += e.sets.filter(s => s.reps !== '').length;
  });
  // if someone logs more sets than targeted, don't let the bar overflow past 100%
  filled = Math.min(filled, total);
  return { filled, total, pct: total > 0 ? Math.round((filled / total) * 100) : 0 };
}

/**
 * Every "Start" button (Today, Workouts, workout detail, plan detail) comes through here.
 * It used to always build a fresh, empty session, silently wiping one already in progress.
 * Now: same workout already running -> just resume it. A different workout running with
 * logged sets -> ask before discarding it. Nothing logged yet -> replace without asking.
 */
export async function startWorkout(workoutId) {
  const w = WorkoutRepo.getWorkout(workoutId);
  if (!w) return;
  const running = trackStateBox.current;
  if (running && running.workoutId === w.id) { push({ type: 'track' }); return; }
  if (running && hasLoggedSets()) {
    const p = workoutProgress();
    const ok = await confirmModal(
      'Workout in progress',
      `${running.workoutName} has ${p.filled} logged set${p.filled === 1 ? '' : 's'}. Starting ${w.name} discards them.`,
      'Discard and start',
    );
    if (!ok) return;
  }
  trackStateBox.current = {
    workoutId: w.id,
    workoutName: w.name,
    color: w.color,
    date: todayStr(),
    rpe: null,
    entries: {}, // exerciseId -> {exerciseName, target, sets:[{reps,weight,notes}]}
  };
  w.exerciseIds.forEach(eid => {
    const ex = ExerciseRepo.getExercise(eid);
    if (!ex) return;
    const target = (w.targets && w.targets[eid]) || null;
    trackStateBox.current.entries[eid] = { exerciseName: ex.name, target, sets: emptySetRows(target && target.sets ? target.sets : 3) };
  });
  saveDraft();
  push({ type: 'track' });
}

export function hasLoggedSets() {
  if (!trackStateBox.current) return false;
  return Object.values(trackStateBox.current.entries).some(e => e.sets.some(s => s.reps !== ''));
}

/**
 * Leaving via the back arrow should behave exactly like switching tabs - the session stays
 * alive in memory (and already-saved in storage), so the Continue-workout banner can still
 * find it. Only the explicit "Discard this workout" button actually clears trackState.
 */
export function exitTrack() {
  pop();
}

export function renderTrack() {
  const trackState = trackStateBox.current;
  if (!trackState) { popToRoot(); return; }
  setTopbar({ title: trackState.workoutName, back: exitTrack });
  const progress = workoutProgress();

  const exBlocks = Object.entries(trackState.entries).map(([exId, entry]) => {
    const repPlaceholder = repRangePlaceholder(entry.target);
    const targetLabel = entry.target && entry.target.sets
      ? `${entry.target.sets} sets${(entry.target.repsMin || entry.target.repsMax) ? ` \u00d7 ${repRangePlaceholder(entry.target)}` : ''} target`
      : '';
    const lastTime = SessionRepo.lastLoggedEntryForExercise(exId);
    const lastTimeLabel = lastTime
      ? `Last time (${lastTime.date}): ${lastTime.sets.map(s => `${s.weight ? s.weight + 'kg' : ''}${s.weight && s.reps ? '×' : ''}${s.reps || ''}`).filter(Boolean).join(', ')}`
      : '';
    const setsHtml = entry.sets.map((s, i) => `
      <div class="set-form" data-setrow="${exId}|${i}" style="margin-top:${i === 0 ? '10px' : '6px'};">
        <span class="set-idx" style="align-self:center;color:var(--text-faint);font-family:var(--font-mono);font-size:13px;">${i + 1}</span>
        <input type="number" inputmode="numeric" placeholder="${esc(repPlaceholder)}" class="reps-input" data-field="reps" value="${esc(s.reps)}" />
        <input type="number" inputmode="decimal" placeholder="kg" class="weight-input" data-field="weight" value="${esc(s.weight)}" />
        <input type="text" placeholder="felt easy…" class="notes-input" data-field="notes" value="${esc(s.notes)}" />
        ${delBtn('Remove set', `data-rmsetrow="${exId}|${i}"`, { iconOnly: true })}
      </div>
    `).join('');
    return `
      <div class="ex-block">
        <div class="ex-head"><h3>${esc(entry.exerciseName)}</h3>${targetLabel ? `<span class="card-sub">${esc(targetLabel)}</span>` : ''}</div>
        ${lastTimeLabel ? `<div class="card-sub" style="color:var(--habit);margin-top:-4px;margin-bottom:6px;">${esc(lastTimeLabel)}</div>` : ''}
        <div class="field-labels">
          <span></span><span>Reps</span><span>KG</span><span class="notes-label">Notes</span><span class="btn-label"></span>
        </div>
        ${setsHtml}
        <button class="btn ghost small" data-addsetrow="${exId}" style="margin-top:8px;">${icon('plus')} Add set</button>
      </div>
    `;
  }).join('');

  $app.innerHTML = `
    <div class="progress-bar" style="margin-bottom:6px;"><div class="progress-bar-fill" style="width:${progress.pct}%;"></div></div>
    <div class="card-sub" style="margin-bottom:16px;">${progress.filled} / ${progress.total} sets logged</div>
    <div class="field" style="margin-bottom:16px;">
      <label>Date</label>
      <input type="date" id="trackDate" value="${trackState.date}" />
    </div>
    ${exBlocks || '<div class="card"><p style="color:var(--text-dim);font-size:13px;">This workout has no exercises yet.</p></div>'}
    <button class="btn ghost small" id="addExTrackBtn" style="margin:4px 0 20px;">${icon('plus')} Add exercise</button>
    <div class="field" style="margin-bottom:20px;">
      <label>Session RPE (optional) - how hard did this feel, 1–10?</label>
      <div class="btn-row" id="rpePicker" style="flex-wrap:wrap;">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button type="button" class="chip ${trackState.rpe === n ? 'c-rust' : 'outline'}" data-rpe="${n}" style="min-width:34px;text-align:center;">${n}</button>`).join('')}
      </div>
    </div>
    <button class="btn primary block" id="finishBtn">${icon('check')} Finish Workout</button>
    ${delBtn('Discard workout', 'id="discardBtn" style="margin-top:10px;"', { block: true })}
  `;

  document.getElementById('trackDate').addEventListener('change', (e) => { trackState.date = e.target.value; saveDraft(); });
  $app.querySelectorAll('[data-rpe]').forEach(b => b.addEventListener('click', () => {
    trackState.rpe = trackState.rpe === Number(b.dataset.rpe) ? null : Number(b.dataset.rpe);
    saveDraft();
    renderTrack();
  }));

  // typing into a set row updates state directly - no re-render, so focus/cursor isn't lost -
  // but we still auto-save the draft, and refresh just the progress bar without touching inputs
  $app.querySelectorAll('.set-form input[data-field]').forEach(inp => {
    inp.addEventListener('input', () => {
      const row = inp.closest('[data-setrow]');
      const [exId, idx] = row.dataset.setrow.split('|');
      trackState.entries[exId].sets[Number(idx)][inp.dataset.field] = inp.value;
      saveDraft();
      const p = workoutProgress();
      const fill = $app.querySelector('.progress-bar-fill');
      const label = $app.querySelector('.progress-bar').nextElementSibling;
      if (fill) fill.style.width = p.pct + '%';
      if (label) label.textContent = `${p.filled} / ${p.total} sets logged`;
    });
  });
  $app.querySelectorAll('[data-addsetrow]').forEach(btn => {
    btn.addEventListener('click', () => {
      trackState.entries[btn.dataset.addsetrow].sets.push({ reps: '', weight: '', notes: '' });
      saveDraft();
      renderTrack();
    });
  });
  $app.querySelectorAll('[data-rmsetrow]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [exId, idx] = btn.dataset.rmsetrow.split('|');
      trackState.entries[exId].sets.splice(Number(idx), 1);
      if (trackState.entries[exId].sets.length === 0) trackState.entries[exId].sets.push({ reps: '', weight: '', notes: '' });
      saveDraft();
      renderTrack();
    });
  });
  document.getElementById('addExTrackBtn').onclick = () => {
    const avail = ExerciseRepo.listExercises().filter(x => !trackState.entries[x.id]);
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
    const addToTrack = (id) => {
      const ex = ExerciseRepo.getExercise(id);
      WorkoutRepo.addExerciseToWorkout(trackState.workoutId, id);
      const w = WorkoutRepo.getWorkout(trackState.workoutId);
      const target = (w.targets && w.targets[id]) || null;
      trackState.entries[id] = { exerciseName: ex.name, target, sets: emptySetRows(target && target.sets ? target.sets : 3) };
    };
    root.querySelector('#quickAdd').onclick = () => {
      const inp = root.querySelector('#quickName');
      const name = inp.value.trim();
      if (!name) return;
      const existing = findExistingExercise(name);
      const ex = existing || ExerciseRepo.createExercise(name);
      if (existing) toast(`"${existing.name}" already exists - added it`);
      addToTrack(ex.id);
      saveDraft();
      closeModal(); renderTrack();
    };
    root.querySelector('#cancelBtn').onclick = closeModal;
    root.querySelector('#saveBtn').onclick = () => {
      const ids = [...root.querySelectorAll('#exList input:checked')].map(i => i.value);
      ids.forEach(addToTrack);
      saveDraft();
      closeModal(); renderTrack();
    };
  };
  document.getElementById('finishBtn').onclick = finishWorkout;
  document.getElementById('discardBtn').onclick = async () => {
    const ok = await confirmModal('Discard workout?', 'This deletes everything logged in this session. This can\'t be undone.', 'Discard');
    if (ok) { trackStateBox.current = null; DraftRepo.clearDraft(); popToRoot(); toast('Workout discarded'); }
  };
}

async function finishWorkout() {
  const trackState = trackStateBox.current;
  if (!hasLoggedSets()) {
    const ok = await confirmModal('No sets logged', 'You haven\'t logged any sets yet. Finish anyway without saving?', 'Finish empty');
    if (!ok) return;
    trackStateBox.current = null; DraftRepo.clearDraft(); popToRoot(); return;
  }
  const entries = Object.entries(trackState.entries)
    .map(([exerciseId, e]) => ({ exerciseId, exerciseName: e.exerciseName, sets: e.sets.filter(s => s.reps !== '') }))
    .filter(e => e.sets.length > 0);
  SessionRepo.saveSession({
    date: trackState.date,
    workoutId: trackState.workoutId,
    workoutName: trackState.workoutName,
    color: trackState.color,
    rpe: trackState.rpe,
    entries,
  });
  trackStateBox.current = null;
  DraftRepo.clearDraft();
  popToRoot();
  toast('Workout saved 💪');
}
