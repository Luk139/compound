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
import { habitCircle } from './habits.js';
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
    startedAt: Date.now(),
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

let trackTimer = null;
const openNotes = new Set(); // "exId|i" rows whose note field is open

function volumeKg(ts) {
  let v = 0;
  Object.values(ts.entries).forEach(e => e.sets.forEach(s => { if (s.reps !== '' && s.weight !== '') v += (parseFloat(s.reps) || 0) * (parseFloat(s.weight) || 0); }));
  return Math.round(v);
}
function fmtElapsed(ms) {
  const m = Math.floor(ms / 60000), sec = Math.floor((ms % 60000) / 1000);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
function shortDate(ds) {
  return new Date(ds + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function renderTrack() {
  const trackState = trackStateBox.current;
  if (!trackState) { popToRoot(); return; }
  setTopbar({ title: trackState.workoutName, back: exitTrack });
  const progress = workoutProgress();
  const isToday = trackState.date === todayStr();

  const exBlocks = Object.entries(trackState.entries).map(([exId, entry]) => {
    const repPlaceholder = repRangePlaceholder(entry.target);
    const targetLabel = entry.target && entry.target.sets
      ? `${entry.target.sets} × ${repRangePlaceholder(entry.target)}` : '';
    const lastTime = SessionRepo.lastLoggedEntryForExercise(exId);
    const lastLabel = lastTime
      ? `Last (${shortDate(lastTime.date)}): ${lastTime.sets.map(s => `${s.weight ? s.weight + ' kg' : ''}${s.weight && s.reps ? ' × ' : ''}${s.reps || ''}`).filter(Boolean).join(', ')}`
      : 'First time';
    const rows = entry.sets.map((s, i) => {
      const key = `${exId}|${i}`;
      const done = s.reps !== '';
      const showNote = s.notes || openNotes.has(key);
      return `
      <div class="tr-set${done ? ' done' : ''}" data-setrow="${key}">
        <span class="tr-n">${i + 1}</span>
        <label class="tr-in"><input type="number" inputmode="decimal" placeholder="—" data-field="weight" value="${esc(s.weight)}" /><em>kg</em></label>
        <label class="tr-in"><input type="number" inputmode="numeric" placeholder="${esc(repPlaceholder)}" data-field="reps" value="${esc(s.reps)}" /><em>reps</em></label>
        <button type="button" class="tr-note-btn${s.notes ? ' has' : ''}" data-note="${key}" aria-label="Note">${icon('edit')}</button>
        <button type="button" class="tr-check" data-quick="${key}" aria-label="Set done" style="--wk:var(--green)">${habitCircle(done ? 'done' : 'due')}</button>
      </div>
      ${showNote ? `<div class="tr-note" data-noterow="${key}"><input type="text" placeholder="Note, e.g. felt easy" data-setrow-note="${key}" value="${esc(s.notes)}" /></div>` : ''}`;
    }).join('');
    return `
      <div class="tr-ex-head"><b>${esc(entry.exerciseName)}</b>${targetLabel ? `<span>${esc(targetLabel)}</span>` : ''}</div>
      <div class="tr-last">${esc(lastLabel)}</div>
      <div class="g-card">${rows}
        <div class="tr-foot"><button type="button" class="g-link" data-addsetrow="${exId}">+ Add Set</button>${entry.sets.length > 1 ? `<button type="button" class="g-link dim" data-rmlast="${exId}">Remove Last</button>` : ''}</div>
      </div>`;
  }).join('');

  $app.innerHTML = `
    <div class="g-card tr-stats">
      ${trackState.startedAt && isToday ? `<div><small>Elapsed</small><b class="tr-time" id="trElapsed">${fmtElapsed(Date.now() - trackState.startedAt)}</b></div>` : ''}
      <div><small>Sets</small><b id="trSets">${progress.filled}<span>/${progress.total}</span></b></div>
      <div><small>Volume</small><b id="trVol">${volumeKg(trackState)}<span> kg</span></b></div>
    </div>
    <div class="g-card" style="margin-top:12px"><label class="g-row"><span class="g-grow">Date</span><input type="date" id="trackDate" value="${trackState.date}" /></label></div>
    ${exBlocks || '<div class="g-card" style="margin-top:12px"><div class="g-row"><span class="g-grow dim">This workout has no exercises yet.</span></div></div>'}
    <div class="g-card g-actions" style="margin-top:24px"><button type="button" class="g-action" id="addExTrackBtn">Add Exercise</button></div>
    <div class="g-label">How hard did it feel? (RPE, optional)</div>
    <div class="g-seg tr-rpe">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button type="button" data-rpe="${n}" class="${trackState.rpe === n ? 'on' : ''}">${n}</button>`).join('')}</div>
    <button class="g-pill block" id="finishBtn" style="margin-top:28px">Finish Workout</button>
    <div class="g-card g-actions" style="margin-top:16px"><button type="button" class="g-action danger center" id="discardBtn">Discard Workout</button></div>
  `;

  clearInterval(trackTimer);
  if (document.getElementById('trElapsed')) {
    trackTimer = setInterval(() => {
      const el = document.getElementById('trElapsed');
      if (!el || !trackStateBox.current) { clearInterval(trackTimer); return; }
      el.textContent = fmtElapsed(Date.now() - trackStateBox.current.startedAt);
    }, 1000);
  }

  const refreshStats = () => {
    const p = workoutProgress();
    const sets = document.getElementById('trSets'); if (sets) sets.innerHTML = `${p.filled}<span>/${p.total}</span>`;
    const vol = document.getElementById('trVol'); if (vol) vol.innerHTML = `${volumeKg(trackState)}<span> kg</span>`;
  };

  document.getElementById('trackDate').addEventListener('change', (e) => { if (e.target.value) { trackState.date = e.target.value; saveDraft(); } });
  $app.querySelectorAll('[data-rpe]').forEach(b => b.addEventListener('click', () => {
    trackState.rpe = trackState.rpe === Number(b.dataset.rpe) ? null : Number(b.dataset.rpe);
    saveDraft();
    renderTrack();
  }));

  // typing updates state directly (no re-render, so focus isn't lost); the row's check follows the reps field
  $app.querySelectorAll('.tr-set input[data-field]').forEach(inp => {
    inp.addEventListener('input', () => {
      const row = inp.closest('[data-setrow]');
      const [exId, idx] = row.dataset.setrow.split('|');
      const set = trackState.entries[exId].sets[Number(idx)];
      set[inp.dataset.field] = inp.value;
      saveDraft();
      const done = set.reps !== '';
      row.classList.toggle('done', done);
      row.querySelector('.tr-check').innerHTML = habitCircle(done ? 'done' : 'due');
      refreshStats();
    });
  });
  $app.querySelectorAll('[data-setrow-note]').forEach(inp => inp.addEventListener('input', () => {
    const [exId, idx] = inp.dataset.setrowNote.split('|');
    trackState.entries[exId].sets[Number(idx)].notes = inp.value;
    saveDraft();
  }));
  $app.querySelectorAll('[data-note]').forEach(btn => btn.addEventListener('click', () => {
    const key = btn.dataset.note;
    if (openNotes.has(key)) openNotes.delete(key); else openNotes.add(key);
    renderTrack();
    const inp = $app.querySelector(`[data-setrow-note="${key}"]`);
    if (inp) inp.focus();
  }));
  // tapping the check of an empty set fills it like the previous set (or the target reps)
  $app.querySelectorAll('[data-quick]').forEach(btn => btn.addEventListener('click', () => {
    const [exId, idx] = btn.dataset.quick.split('|');
    const entry = trackState.entries[exId];
    const i = Number(idx);
    const set = entry.sets[i];
    if (set.reps !== '') return; // already done; edit the numbers instead
    const prev = entry.sets.slice(0, i).reverse().find(x => x.reps !== '');
    const t = entry.target;
    set.reps = prev ? prev.reps : String((t && (t.repsMax || t.repsMin)) || 10);
    if (!set.weight) set.weight = prev ? prev.weight : '';
    saveDraft();
    renderTrack();
  }));
  $app.querySelectorAll('[data-addsetrow]').forEach(btn => {
    btn.addEventListener('click', () => {
      trackState.entries[btn.dataset.addsetrow].sets.push({ reps: '', weight: '', notes: '' });
      saveDraft();
      renderTrack();
    });
  });
  $app.querySelectorAll('[data-rmlast]').forEach(btn => {
    btn.addEventListener('click', () => {
      const sets = trackState.entries[btn.dataset.rmlast].sets;
      if (sets.length > 1) sets.pop();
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
