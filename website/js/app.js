/**
 * app.js (website)
 * ------------------------------------------------------------------
 * Full read/write for Weight, Habits, and Food - every mutation
 * pushes back to the same Firestore document the phone reads/writes.
 * Workouts, Plans, Programs, Exercises, Runs, and Calendar are still
 * view-only (click-through detail views, no create/edit/delete yet).
 * ------------------------------------------------------------------
 */

import { watchAuthState, signInWithGoogle, checkRedirectResult, signOutOfGoogle, fetchBackup, pushBackup, watchBackup, deleteAccountAndData } from './firebase-init.js';
import { Chip, ProgressBar, NumberBadge, Card, CardHeader, BackBar, infoToggle } from './components.js';
import { CHALLENGES, getChallenge, challengeContents } from './challenges.js';
import * as PP from './programProgress.js';
import * as AI from './macroAI.js';
import { normalizeFoodNotes, mergeFoodNote } from './syncMerge.js';
import * as ExportSections from './exportSections.js';
import { initWebLook, afterWebRender, renderHomeW, appearanceSettingsHtml, wireAppearanceSettings, seasonCardW, triIconW } from './webLook.js';

// Registering this is one of the things Chrome/Edge check for before offering to install the
// site as a PWA - see sw.js for why it deliberately doesn't cache anything yet.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(e => console.error('Service worker registration failed:', e));
  });
}

const $signInScreen = document.getElementById('signInScreen');
const $appShell = document.getElementById('appShell');
const $bootLoading = document.getElementById('bootLoading');
const $signInBtn = document.getElementById('googleSignInBtn');
const $previewBtn = document.getElementById('previewBtn');
const $signInError = document.getElementById('signInError');
const $signOutBtn = document.getElementById('signOutBtn');
const $userEmail = document.getElementById('userEmail');
const $content = document.getElementById('content');
const $detailModal = document.getElementById('detailModal');
const $modalContent = document.getElementById('modalContent');
const $modalCloseBtn = document.getElementById('modalCloseBtn');

let backup = null;
initWebLook({ getBackup: () => backup, today: () => localToday(), programState: p => programState(p), currentProgramId: () => getCurrentProgramId() });
let activeSection = 'dashboard';
let inPreviewMode = false;
let currentUid = null;

const VALID_SECTIONS = ['dashboard', 'home', 'programs', 'plans', 'workouts', 'exercises', 'runs', 'calendar', 'weight', 'habits', 'food', 'calculator', 'settings', 'challenges', 'journal'];

/** The one place a section switch happens - keeps activeSection, the sidebar's active-item
 *  styling, any lingering detail view, and the browser's own URL bar all in sync, instead of
 *  three separate call sites each updating some of those but not the URL (which is why the URL
 *  never changed no matter where you navigated - nothing was ever telling the browser). */
function navigateToSection(section, { pushHistory = true } = {}) {
  activeSection = section;
  detailView = null;
  journalView = null;
  document.querySelectorAll('.nav-item[data-section]').forEach(b => b.classList.toggle('active', b.dataset.section === section));
  if (pushHistory) history.pushState({ section }, '', `/${section}`);
  render();
}

// If the page was loaded directly at a URL like /habits (bookmarked, refreshed, or shared),
// start on that section instead of always defaulting to the dashboard - the other half of the
// URL actually meaning something, not just changing when you click around inside the app.
const initialSection = window.location.pathname.replace(/^\//, '');
if (VALID_SECTIONS.includes(initialSection)) {
  activeSection = initialSection;
  document.querySelectorAll('.nav-item[data-section]').forEach(b => b.classList.toggle('active', b.dataset.section === initialSection));
}

window.addEventListener('popstate', (e) => {
  const section = (e.state && e.state.section) || 'dashboard';
  navigateToSection(section, { pushHistory: false });
});
let detailView = null; // { type: 'program'|'plan'|'workout'|'tracking', id: string|null, editing: bool } - id null means "creating new"

// Declared this early deliberately: checkForTrackingDraft() below can run synchronously as part of
// the initial auth/backup callback chain, before the JS engine reaches a later-positioned const -
// which would otherwise throw "Cannot access before initialization".
const TRACKING_DRAFT_KEY = 'ironlog_web_tracking_draft';
let trackingSession = null; // { workoutId, workoutName, color, date, entries: { exerciseId: { exerciseName, sets: [{reps, weight}] } } }
let showDraftBanner = false; // a dismissible prompt, not a forced redirect - set once on boot if a draft exists

const SAMPLE_BACKUP = {
  exercises: { e1: { id: 'e1', name: 'Bench Press' }, e2: { id: 'e2', name: 'Squat' }, e3: { id: 'e3', name: 'Deadlift' }, e4: { id: 'e4', name: 'Pull-ups' } },
  workouts: {
    w1: { id: 'w1', name: 'Push', color: 'rust', exerciseIds: ['e1'] },
    w2: { id: 'w2', name: 'Pull', color: 'blue', exerciseIds: ['e4'] },
    w3: { id: 'w3', name: 'Legs', color: 'gold', exerciseIds: ['e2', 'e3'] },
  },
  plans: { p1: { id: 'p1', name: 'Push Pull Legs', goal: 'Strength', itemOrder: [{ type: 'workout', id: 'w1' }, { type: 'workout', id: 'w2' }, { type: 'workout', id: 'w3' }] } },
  programs: { pr1: { id: 'pr1', name: '8-Week Comeback', goal: 'Build back up after time off', startDate: '2026-08-10', weeks: Array(8).fill({}) } },
  runs: {
    r1: { id: 'r1', date: '2026-09-05', distance: '5', pace: '5:30', structure: '' },
    r2: { id: 'r2', date: '2026-09-02', distance: '8', pace: '5:10', structure: '6x400m @ 1:45' },
  },
  sessions: {
    s1: { id: 's1', date: '2026-09-06', workoutName: 'Push', color: 'rust', entries: [{}, {}] },
    s2: { id: 's2', date: '2026-09-04', workoutName: 'Pull', color: 'blue', entries: [{}] },
  },
  runTemplates: {},
  habits: {
    h1: { id: 'h1', name: '10k steps' },
    h2: { id: 'h2', name: 'Read' },
    h3: { id: 'h3', name: 'D3K2', intervalDays: 5 },
  },
  habitLogs: {
    hl1: { id: 'hl1', habitId: 'h1', date: new Date().toISOString().slice(0, 10) },
    hl2: { id: 'hl2', habitId: 'h2', date: new Date().toISOString().slice(0, 10) },
  },
  foodNotes: {
    f1: { id: 'f1', date: '2026-09-06', text: 'Eggs and toast for breakfast, chicken and rice for lunch', calories: 650, protein: 45, carbs: null, fat: null },
    f2: { id: 'f2', date: '2026-09-05', text: 'Pasta with tomato sauce', calories: null, protein: null, carbs: null, fat: null },
  },
  weightEntries: {
    wt1: { id: 'wt1', date: '2026-09-06', weightKg: 87.5 },
    wt2: { id: 'wt2', date: '2026-08-01', weightKg: 89 },
  },
};

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function colorChip(c) { return `c-${c || 'rust'}`; }

checkRedirectResult().catch((e) => {
  console.error(e);
  $signInError.textContent = 'Sign-in failed - check the console for details.';
  $signInError.hidden = false;
});

$signInBtn.onclick = async () => {
  $signInError.hidden = true;
  $signInBtn.disabled = true;
  $signInBtn.style.opacity = '0.6';
  try {
    await signInWithGoogle();
  } catch (e) {
    console.error(e);
    $signInError.textContent = 'Sign-in failed - check the console for details.';
    $signInError.hidden = false;
    $signInBtn.disabled = false;
    $signInBtn.style.opacity = '';
  }
};

$signOutBtn.onclick = async () => {
  if (inPreviewMode) {
    inPreviewMode = false;
    backup = null;
    $appShell.hidden = true;
    $bootLoading.hidden = true;
    $signInScreen.hidden = false;
    return;
  }
  await signOutOfGoogle();
};

$previewBtn.onclick = () => {
  inPreviewMode = true;
  backup = SAMPLE_BACKUP;
  $bootLoading.hidden = true;
  $signInScreen.hidden = true;
  $appShell.hidden = false;
  $userEmail.textContent = 'Preview mode (no account)';
  setAvatar('P');
  render();
};

document.querySelectorAll('.nav-item[data-section]').forEach(btn => {
  btn.addEventListener('click', () => navigateToSection(btn.dataset.section));
});

let unwatchBackup = null;

watchAuthState(async (user) => {
  if (inPreviewMode) return;
  $bootLoading.hidden = true;
  if (!user) {
    $signInScreen.hidden = false;
    $appShell.hidden = true;
    currentUid = null;
    if (unwatchBackup) { unwatchBackup(); unwatchBackup = null; }
    return;
  }
  currentUid = user.uid;
  $signInScreen.hidden = true;
  $appShell.hidden = false;
  $userEmail.textContent = user.email || '';
  setAvatar(user.displayName || user.email || '?');
  $content.innerHTML = '<p class="loading">Loading your data…</p>';
  // Realtime subscription - this single call both loads the data initially and keeps it live
  // afterward, so changes made on the phone (or another browser tab) appear here automatically,
  // with no page refresh or button press needed.
  if (unwatchBackup) unwatchBackup();
  let firstBackupLoad = true;
  unwatchBackup = watchBackup(user.uid, (newBackup, needsPush) => {
    backup = newBackup;
    migrateIntervalHistory(backup);
    const combined = backup ? normalizeFoodNotes(backup) : false; // one food note per day
    if (needsPush || combined) saveAndPush(); // this tab has something the cloud copy doesn't have yet
    if (!backup) {
      $content.innerHTML = `<p class="loading">No synced data found for this account yet. Open the phone app, sign in with the same Google account, and use Settings → "Sync to cloud" first.</p>`;
      return;
    }
    if (firstBackupLoad) {
      firstBackupLoad = false;
      checkForTrackingDraft();
      setTimeout(wFoodBackfill, 6000);
    }
    render();
  }, () => backup);
});

/** Generates a new id for a locally-created record, matching the phone app's id shape closely enough. */
function newId() {
  return (crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`);
}

/**
 * Non-destructive import: adds a shared workout/plan/program into the existing library without
 * touching or replacing anything already here. Ports the exact same logic as the phone app's
 * mergeImportPackage() (data/backupRepository.js) - exercises and run templates are deduped by
 * name (case-insensitive) against what's already here, everything else (workouts, plans,
 * programs) is always added fresh with new ids, and a program's weeks get their planId remapped
 * to point at the newly-created plans rather than the package's own placeholder ids.
 */
function mergeImportPackage(pkg) {
  const exerciseIdMap = {};
  Object.values(pkg.exercises || {}).forEach(e => {
    const existing = Object.values(backup.exercises || {}).find(x => x.name.trim().toLowerCase() === e.name.trim().toLowerCase());
    if (existing) {
      exerciseIdMap[e.id] = existing.id;
    } else {
      const id = newId();
      backup.exercises[id] = { id, name: e.name };
      exerciseIdMap[e.id] = id;
    }
  });

  const workoutIdMap = {};
  Object.values(pkg.workouts || {}).forEach(w => {
    const id = newId();
    const newExerciseIds = w.exerciseIds.map(eid => exerciseIdMap[eid]).filter(Boolean);
    const newTargets = {};
    Object.entries(w.targets || {}).forEach(([eid, t]) => {
      const mapped = exerciseIdMap[eid];
      if (mapped) newTargets[mapped] = t;
    });
    backup.workouts[id] = { id, name: w.name, color: w.color || 'rust', exerciseIds: newExerciseIds, targets: newTargets };
    workoutIdMap[w.id] = id;
  });

  const runTemplateIdMap = {};
  Object.values(pkg.runTemplates || {}).forEach(r => {
    const existing = Object.values(backup.runTemplates || {}).find(x => x.name.trim().toLowerCase() === r.name.trim().toLowerCase());
    if (existing) {
      runTemplateIdMap[r.id] = existing.id;
    } else {
      const id = newId();
      backup.runTemplates[id] = { id, name: r.name, color: r.color || 'rust', goal: r.goal || '' };
      runTemplateIdMap[r.id] = id;
    }
  });

  const planIdMap = {};
  Object.values(pkg.plans || {}).forEach(p => {
    const id = newId();
    const newWorkoutIds = p.workoutIds.map(wid => workoutIdMap[wid]).filter(Boolean);
    const newRunTemplateIds = (p.runTemplateIds || []).map(rid => runTemplateIdMap[rid]).filter(Boolean);
    const newItemOrder = (p.itemOrder || []).map(it => {
      const mapped = it.type === 'workout' ? workoutIdMap[it.id] : runTemplateIdMap[it.id];
      return mapped ? { type: it.type, id: mapped } : null;
    }).filter(Boolean);
    backup.plans[id] = { id, name: p.name, goal: p.goal || '', workoutIds: newWorkoutIds, runTemplateIds: newRunTemplateIds, itemOrder: newItemOrder };
    if (p.daily) backup.plans[id].daily = true;
    planIdMap[p.id] = id;
  });

  if (!backup.programs) backup.programs = {};
  const programIdMap = {};
  Object.values(pkg.programs || {}).forEach(prog => {
    const id = newId();
    const newWeeks = (prog.weeks || []).map(w => ({
      id: newId(),
      label: w.label,
      note: w.note || '',
      planId: w.planId ? (planIdMap[w.planId] || null) : null,
    }));
    backup.programs[id] = { id, name: prog.name, goal: prog.goal || '', weeks: newWeeks, startDate: null, progress: { done: {}, skipped: [] } };
    programIdMap[prog.id] = id;
  });

  if (!backup.habits) backup.habits = {};
  let habitsAdded = 0;
  Object.values(pkg.habits || {}).forEach(h => {
    const exists = Object.values(backup.habits).some(x => x.name.trim().toLowerCase() === h.name.trim().toLowerCase());
    if (exists) return;
    const id = newId();
    backup.habits[id] = { id, name: h.name, intervalDays: h.intervalDays && h.intervalDays > 1 ? h.intervalDays : null, createdAt: localToday() };
    if (h.autoTrack) backup.habits[id].autoTrack = h.autoTrack;
    habitsAdded++;
  });

  return {
    exercisesAdded: Object.keys(exerciseIdMap).length,
    workoutsAdded: Object.keys(workoutIdMap).length,
    runTemplatesAdded: Object.keys(runTemplateIdMap).length,
    plansAdded: Object.keys(planIdMap).length,
    programsAdded: Object.keys(pkg.programs || {}).length,
    habitsAdded,
    planIds: planIdMap,
    programIds: programIdMap,
  };
}

/**
 * Persists the current in-memory `backup` object - call this after any local mutation (toggling
 * a habit, logging weight, adding a food note). In preview mode this is a no-op (nothing to push
 * to, and nothing should be), otherwise it writes the whole backup back to Firestore, same shape
 * the phone app uses, so the phone picks up web-made edits on its own next "Restore from cloud."
 */
async function saveAndPush() {
  if (inPreviewMode) return;
  if (!currentUid) return;
  try {
    const merged = await pushBackup(currentUid, backup);
    // another device wrote meanwhile: its changes were merged in, show them
    if (merged && merged !== backup) { backup = merged; render(); }
  } catch (e) {
    console.error('Failed to save to cloud:', e);
  }
}

function setAvatar(name) {
  const el = document.getElementById('userAvatar');
  if (el) el.textContent = String(name).trim().charAt(0).toUpperCase();
}

/** Small live counts next to a few sidebar items (current week, habits today, latest weight). */
function updateSidebarCounts() {
  const set = (sec, text) => { const el = document.querySelector(`.nav-count[data-count="${sec}"]`); if (el) el.textContent = text || ''; };
  try {
    const pid = getCurrentProgramId();
    const prog = pid ? backup.programs[pid] : null;
    const wi = prog ? currentWeekIndex(prog) : null;
    set('programs', wi != null ? `Week ${wi + 1}` : '');
    const today = localToday();
    const logs = Object.values(backup.habitLogs || {});
    const habits = wHabits();
    const due = habits.filter(h => isHabitDueOn(h, today, logs.filter(l => l.habitId === h.id).map(l => l.date).sort()));
    set('habits', due.length ? `${due.filter(h => logs.some(l => l.habitId === h.id && l.date === today)).length} of ${due.length}` : '');
    const w = Object.values(backup.weightEntries || {}).sort((a, b) => a.date.localeCompare(b.date)).pop();
    set('weight', w ? String(w.weightKg) : '');
  } catch (e) { /* counts are decoration only */ }
}

function render() {
  if (!backup) return;
  updateSidebarCounts();
  const renderers = {
    programs: () => renderProgramsW(null), plans: () => renderPlansW(null), workouts: () => renderWorkoutsW(null), exercises: renderExercisesW,
    runs: renderRunsW, calendar: renderCalendarW, weight: renderWeightW, habits: renderHabitsW, food: renderFoodW,
    dashboard: renderDashboard, home: renderHomeW, calculator: renderCalculatorW, settings: renderSettings, challenges: renderChallenges, journal: renderJournal,
  };
  wEnsureSelection();
  const bannerHtml = (showDraftBanner && trackingSession && !(detailView && detailView.type === 'tracking') && !(activeSection === 'dashboard' && !detailView)) ? `
    <div class="item-card" style="border-left:3px solid var(--habit);margin-bottom:20px;flex-direction:column;align-items:stretch;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div><strong style="color:var(--text);">Unfinished workout:</strong> <span style="color:var(--text-dim);">${esc(trackingSession.workoutName)}, from ${esc(trackingSession.date)}</span></div>
        <div style="display:flex;gap:8px;">
          <button class="add-btn" style="margin-bottom:0;" data-action="resume-draft">Resume</button>
          ${delBtn('Discard', 'data-action="discard-draft"')}
        </div>
      </div>
    </div>` : '';
  wChartQueue = [];
  try {
    if (detailView) {
      $content.innerHTML = bannerHtml + `<div class="content-inner">${renderDetailView()}</div>`;
      wireDetailView();
    } else {
      $content.innerHTML = bannerHtml + `<div class="content-inner">${renderers[activeSection]()}</div>`;
      if (activeSection === 'calculator') wireCalculatorW();
      if (activeSection === 'settings') wireSettings();
      if (activeSection === 'journal') wireJournal();
    }
    wDrawCharts();
    try { afterWebRender(activeSection, detailView); } catch (e) { console.error(e); }
    if (bannerHtml) {
      document.querySelector('[data-action="resume-draft"]').onclick = () => {
        showDraftBanner = false;
        detailView = { type: 'tracking', id: trackingSession.workoutId, editing: false };
        render();
      };
      document.querySelector('[data-action="discard-draft"]').onclick = () => {
        showDraftBanner = false;
        trackingSession = null;
        clearTrackingDraft();
        render();
      };
    }
  } catch (e) {
    // A silent failure here used to leave the *previous* section's content on screen while the
    // sidebar still showed the new one as active - very confusing to debug from the outside.
    // Surface it visibly instead.
    console.error(`Error rendering "${activeSection}":`, e);
    $content.innerHTML = `<div class="content-inner"><p class="loading">Something went wrong showing this section - check the browser console for the exact error.</p></div>`;
  }
}

function openDetailPage(type, id) {
  detailView = { type, id, editing: false };
  render();
}
function openCreatePage(type) {
  detailView = { type, id: null, editing: true };
  render();
}
function closeDetailPage() {
  detailView = null;
  render();
}

$content.addEventListener('click', (e) => {
  const row = e.target.closest('[data-open]');
  const action = e.target.closest('[data-action]');
  // A specific data-action element nested inside a data-open card (e.g. a "Start" button on a
  // workout card) should win over the card's own "open this" click - otherwise the button click
  // would just be swallowed by the surrounding card's navigate-to-detail behavior.
  if (action && (!row || row.contains(action))) {
    e.preventDefault();
    const [kind, ...rest] = action.dataset.action.split(':');
    const id = rest.join(':');
    if (wHandleAction(kind, id)) return;
    if (kind === 'toggle-habit') toggleHabitToday(id);
    else if (kind === 'toggle-info') {
      const el = document.getElementById(id);
      if (el) el.hidden = !el.hidden;
    }
    else if (kind === 'toggle-habit-date') {
      const [habitId, dateStr] = id.split('|');
      toggleHabitOnDate(habitId, dateStr);
    }
    else if (kind === 'add-weight') openWeightFormModal(null);
    else if (kind === 'edit-weight') openWeightFormModal(id);
    else if (kind === 'add-food') {
      // one note per day: open today's note if there is one, like the phone
      const ex = Object.values(backup.foodNotes || {}).find(n => n.date === localToday());
      if (ex) { detailView = { type: 'food', id: ex.id, editing: true }; render(); } else openCreatePage('food');
    }
    else if (kind === 'edit-food') openDetailPage('food', id);
    else if (kind === 'cal-prev') { calendarMonth--; if (calendarMonth < 0) { calendarMonth = 11; calendarYear--; } render(); }
    else if (kind === 'cal-next') { calendarMonth++; if (calendarMonth > 11) { calendarMonth = 0; calendarYear++; } render(); }
    else if (kind === 'cal-today') { calendarYear = null; calendarMonth = null; render(); }
    else if (kind === 'hab-prev') { habitsMonth--; if (habitsMonth < 0) { habitsMonth = 11; habitsYear--; } render(); }
    else if (kind === 'hab-next') { habitsMonth++; if (habitsMonth > 11) { habitsMonth = 0; habitsYear++; } render(); }
    else if (kind === 'hab-today') { habitsYear = null; habitsMonth = null; render(); }
    else if (kind === 'new-habit') openCreatePage('habit');
    else if (kind === 'open-habit') openDetailPage('habit', id);
    else if (kind === 'new-journal') { flushJournalEntry(); flushJournalNote(); journalView = null; journalSel = null; journalDraftDate = localToday(); render(); }
    else if (kind === 'edit-journal') { flushJournalEntry(); flushJournalNote(); journalView = null; journalSel = id; journalDraftDate = null; render(); }
    else if (kind === 'journal-notes') { flushJournalEntry(); flushJournalNote(); journalView = 'notes'; render(); }
    else if (kind === 'open-note') { flushJournalEntry(); flushJournalNote(); journalView = { note: id }; render(); }
    else if (kind === 'journal-delete') deleteJournalEntryWeb();
    else if (kind === 'note-delete') deleteJournalNoteWeb(id);
    else if (kind === 'delete-exercise') deleteExerciseWeb(id);
    else if (kind === 'delete-runtpl') deleteRunTemplateWeb(id);
    else if (kind === 'jump-weight') navigateToSection('weight');
    else if (kind === 'dash-resume' && trackingSession) { showDraftBanner = false; detailView = { type: 'tracking', id: trackingSession.workoutId, editing: false }; render(); }
    else if (kind === 'dash-discard') { if (confirm('Discard the unfinished workout?')) { showDraftBanner = false; trackingSession = null; clearTrackingDraft(); render(); } }
    else if (kind === 'new-workout') openCreatePage('workout');
    else if (kind === 'new-plan') openCreatePage('plan');
    else if (kind === 'new-program') openCreatePage('program');
    else if (kind === 'import-share') importSharedFile(id);
    else if (kind === 'challenge-start') startChallengeWeb(id);
    else if (kind === 'workout-start') startWorkoutTracking(id);
    else if (kind === 'add-run') openRunFormModal(null);
    else if (kind === 'edit-run') openRunFormModal(id);
    else if (kind === 'pin-program') setPinnedProgram(id);
    else if (kind === 'pin-plan') setPinnedPlan(id);
    return;
  }
  if (row) {
    e.preventDefault();
    const [kind, id] = row.dataset.open.split(':');
    if (kind === 'program') openDetailPage('program', id);
    else if (kind === 'plan') openDetailPage('plan', id);
    else if (kind === 'workout') openDetailPage('workout', id);
    else if (kind === 'day') openDayDetail(id);
    else if (kind === 'tab') navigateToSection(id);
  }
});
$modalCloseBtn.addEventListener('click', closeDetailModal);
$detailModal.addEventListener('click', (e) => {
  if (e.target === $detailModal) { closeDetailModal(); return; }
  const row = e.target.closest('[data-open]');
  if (!row) return;
  const [kind, id] = row.dataset.open.split(':');
  if (kind === 'workout') openWorkoutDetail(id);
});

function openDetailModal(html) {
  $modalContent.innerHTML = html;
  $detailModal.hidden = false;
}
function closeDetailModal() {
  $detailModal.hidden = true;
}

/** The program/plan currently being followed - explicitly pinned by the user, since with more
 *  than one of either there's no way to guess which one is "current" reliably. Falls back to the
 *  only one that exists if there's exactly one and nothing's been pinned yet. */
function getCurrentProgramId() {
  if (backup.pinnedProgramId && backup.programs[backup.pinnedProgramId]) return backup.pinnedProgramId;
  const ids = Object.keys(backup.programs || {});
  return ids.length === 1 ? ids[0] : null;
}
function getCurrentPlanId() {
  if (backup.pinnedPlanId && backup.plans[backup.pinnedPlanId]) return backup.pinnedPlanId;
  const ids = Object.keys(backup.plans || {});
  return ids.length === 1 ? ids[0] : null;
}
function setPinnedProgram(id) { backup.pinnedProgramId = id; saveAndPush(); render(); }
function setPinnedPlan(id) { backup.pinnedPlanId = id; saveAndPush(); render(); }

/** Date-free program progress (programProgress.js, same file as the phone): the current week is
 *  the first one not finished or skipped. Old programs with only a startDate are converted on
 *  first look; the converted progress is saved with the next change. */
function programState(program) {
  PP.ensureProgress(backup, program, localToday());
  return PP.programState(backup, program, localToday());
}

/** 0-based index of the program's current week, or null if it has no weeks or is finished. */
function currentWeekIndex(program) {
  if (!program || !(program.weeks || []).length) return null;
  const st = programState(program);
  return st.currentIndex === -1 ? null : st.currentIndex;
}

/** A NEW session/run was just saved: credit it to the pinned program's current week if it fits. */
function recordProgramLog(logId) {
  PP.recordLogged(backup, logId, localToday());
}

/** True if this session counted for a program week whose label or note mentions "deload". Used
 *  to keep deload sessions out of "last time" references (same rule as the phone). */
function isDeloadSession(sessionId) {
  const hit = PP.weekForLog(backup, sessionId);
  return !!hit && `${hit.week.label || ''} ${hit.week.note || ''}`.toLowerCase().includes('deload');
}

/** Most recent past session (excluding deload weeks) that logged this exercise - shown while
 *  tracking a new session so you can see what you lifted last time without digging through
 *  history. Mirrors the phone's sessionRepository.lastLoggedEntryForExercise(). */
function lastLoggedEntryForExercise(exerciseId) {
  const sessions = Object.values(backup.sessions || {})
    .filter(s => s.entries && s.entries.some(e => e.exerciseId === exerciseId) && !isDeloadSession(s.id))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!sessions.length) return null;
  const session = sessions[0];
  const entry = session.entries.find(e => e.exerciseId === exerciseId);
  return { date: session.date, sets: entry.sets };
}

const COLORS = ['rust', 'gold', 'blue', 'plum', 'teal', 'green'];

function repRangePlaceholder(target) {
  if (!target) return '10';
  if (target.repsMin && target.repsMax) return `${target.repsMin}-${target.repsMax}`;
  if (target.repsMin) return `${target.repsMin}+`;
  if (target.repsMax) return `≤${target.repsMax}`;
  return '10';
}

function saveTrackingDraft() {
  try { localStorage.setItem(TRACKING_DRAFT_KEY, JSON.stringify(trackingSession)); } catch (e) { /* ignore */ }
}
function loadTrackingDraft() {
  try {
    const raw = localStorage.getItem(TRACKING_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function clearTrackingDraft() {
  try { localStorage.removeItem(TRACKING_DRAFT_KEY); } catch (e) { /* ignore */ }
}

function startWorkoutTracking(workoutId) {
  const w = backup.workouts[workoutId];
  if (!w) return;
  if (trackingSession && trackingSession.workoutId === w.id) {
    showDraftBanner = false;
    detailView = { type: 'tracking', id: w.id, editing: false };
    render();
    return;
  }
  const hasSets = trackingSession && Object.values(trackingSession.entries || {}).some(e => (e.sets || []).some(s => s.reps !== ''));
  if (hasSets && !confirm(`${trackingSession.workoutName} is still in progress with logged sets. Starting ${w.name} discards them. Continue?`)) return;
  showDraftBanner = false; // starting a fresh session supersedes any old unresolved draft banner
  trackingSession = {
    workoutId: w.id,
    workoutName: w.name,
    color: w.color,
    date: localToday(),
    entries: {},
  };
  (w.exerciseIds || []).forEach(eid => {
    const ex = backup.exercises[eid];
    if (!ex) return;
    const target = (w.targets && w.targets[eid]) || null;
    const setCount = target && target.sets ? target.sets : 3;
    trackingSession.entries[eid] = {
      exerciseName: ex.name,
      target,
      sets: Array.from({ length: setCount }, () => ({ reps: '', weight: '', notes: '' })),
    };
  });
  detailView = { type: 'tracking', id: workoutId, editing: false };
  saveTrackingDraft();
  render();
}

function renderTrackingPage() {
  if (!trackingSession) return '<p class="empty-note">No workout in progress.</p>';
  const ts = trackingSession;
  const allSets = Object.values(ts.entries).flatMap(e => e.sets);
  const filled = allSets.filter(s => s.reps !== '' || s.weight !== '').length;
  const pct = allSets.length ? Math.round((filled / allSets.length) * 100) : 0;
  return `
    ${BackBar('Workouts')}
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px;">
      <h2 class="section-title" style="margin-bottom:0;">${esc(ts.workoutName)}</h2>
      ${Chip(ts.color, ts.color)}
    </div>
    ${ProgressBar(pct)}
    <div class="item-sub" style="margin-bottom:20px;">${filled} / ${allSets.length} sets logged</div>
    ${Object.entries(ts.entries).map(([exId, entry], exIdx, allEx) => {
      const last = lastLoggedEntryForExercise(exId);
      const lastLabel = last ? `Last time (${last.date}): ${last.sets.map(s => `${s.weight ? s.weight + 'kg' : ''}${s.weight && s.reps ? '×' : ''}${s.reps || ''}`).filter(Boolean).join(', ')}` : '';
      const targetLabel = entry.target && entry.target.sets ? `${entry.target.sets} sets target` : '';
      return Card({
        accent: ts.color,
        content: `
          <div style="display:flex;align-items:baseline;gap:8px;">
            <div class="item-name">${esc(entry.exerciseName)}</div>
            ${targetLabel ? `<span class="item-sub">${esc(targetLabel)}</span>` : ''}
            <span style="margin-left:auto;display:flex;gap:4px;">
              <button class="btn" title="Move up" ${exIdx === 0 ? 'disabled' : ''} data-track-action="move-ex:${exId}|-1" style="padding:4px 10px;">↑</button>
              <button class="btn" title="Move down" ${exIdx === allEx.length - 1 ? 'disabled' : ''} data-track-action="move-ex:${exId}|1" style="padding:4px 10px;">↓</button>
              ${delBtn('Remove exercise', `data-track-action="remove-ex:${exId}"`, { iconOnly: true })}
            </span>
          </div>
          ${lastLabel ? `<div class="item-sub" style="color:var(--habit);margin-bottom:8px;">${esc(lastLabel)}</div>` : ''}
          <div style="display:flex;gap:8px;margin-top:10px;padding:0 34px 0 24px;font-size:10px;color:var(--text-faint);">
            <span style="width:80px;">Reps</span><span style="width:80px;">KG</span><span style="flex:1;">Notes</span>
          </div>
          <div class="track-sets" data-exercise="${exId}" style="display:flex;flex-direction:column;gap:6px;">
            ${entry.sets.map((s, i) => `
              <div style="display:flex;gap:8px;align-items:center;">
                <span style="width:16px;color:var(--text-faint);font-size:12px;">${i + 1}</span>
                <input type="number" inputmode="numeric" autocomplete="off" placeholder="${esc(repRangePlaceholder(entry.target))}" data-set-reps="${i}" value="${s.reps}" style="width:80px;" />
                <input type="number" inputmode="decimal" autocomplete="off" placeholder="kg" data-set-weight="${i}" value="${s.weight}" style="width:80px;" />
                <input type="text" autocomplete="off" placeholder="felt easy..." data-set-notes="${i}" value="${esc(s.notes || '')}" style="flex:1;min-width:0;" />
                ${delBtn('Remove set', `data-track-action="remove-set:${exId}|${i}"`, { iconOnly: true })}
              </div>
            `).join('')}
          </div>
          <button class="add-btn" style="margin-top:10px;margin-bottom:0;" data-track-action="add-set:${exId}">+ Add set</button>
        `,
      });
    }).join('')}
    <div class="card" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:12px 14px;margin-top:14px;">
      <select id="trAddEx" style="flex:1;min-width:180px;"><option value="">Add an exercise…</option>${Object.values(backup.exercises || {}).filter(e => !ts.entries[e.id]).sort((a, b) => a.name.localeCompare(b.name)).map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select>
      <input type="number" id="trAddSets" min="1" max="10" value="3" style="width:64px;" title="Sets" /><span class="item-sub">sets ×</span>
      <input type="number" id="trAddMin" placeholder="8" style="width:64px;" title="Reps from" /><span class="item-sub">to</span>
      <input type="number" id="trAddMax" placeholder="12" style="width:64px;" title="Reps to" /><span class="item-sub">reps</span>
      <button class="btn" data-track-action="add-ex">Add</button>
    </div>
    <div style="display:flex;gap:10px;margin-top:20px;">
      ${delBtn('Discard', 'data-track-action="discard" style="margin-right:auto;"')}
      <button class="btn primary" data-track-action="finish">Finish workout</button>
    </div>
  `;
}

function wireTrackingPage() {
  document.querySelectorAll('[data-set-weight], [data-set-reps], [data-set-notes]').forEach(input => {
    input.addEventListener('change', (e) => {
      const container = e.target.closest('.track-sets');
      const exId = container.dataset.exercise;
      const setIndex = Number(e.target.dataset.setWeight ?? e.target.dataset.setReps ?? e.target.dataset.setNotes);
      const field = e.target.dataset.setWeight != null ? 'weight' : e.target.dataset.setReps != null ? 'reps' : 'notes';
      trackingSession.entries[exId].sets[setIndex][field] = e.target.value;
      saveTrackingDraft();
    });
  });
  document.querySelectorAll('[data-track-action]').forEach(el => {
    el.addEventListener('click', () => {
      const [action, payload] = el.dataset.trackAction.split(':');
      const exId = payload;
      if (action === 'add-set') {
        trackingSession.entries[exId].sets.push({ reps: '', weight: '', notes: '' });
        saveTrackingDraft();
        render();
      } else if (action === 'remove-set') {
        const [rExId, setIndex] = payload.split('|');
        trackingSession.entries[rExId].sets.splice(Number(setIndex), 1);
        saveTrackingDraft();
        render();
      } else if (action === 'move-ex' || action === 'remove-ex') {
        const [mId, dir] = payload.split('|');
        const ids = Object.keys(trackingSession.entries);
        const i = ids.indexOf(mId);
        if (action === 'remove-ex') {
          const logged = trackingSession.entries[mId].sets.some(x => x.reps !== '' || x.weight !== '');
          if (logged && !window.confirm(`Remove ${trackingSession.entries[mId].exerciseName} and its logged sets from this workout?`)) return;
          ids.splice(i, 1);
        } else {
          const j = i + Number(dir);
          if (j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
        }
        const old = trackingSession.entries;
        trackingSession.entries = Object.fromEntries(ids.map(k => [k, old[k]]));
        saveTrackingDraft();
        render();
      } else if (action === 'add-ex') {
        const id = document.getElementById('trAddEx').value;
        const ex = backup.exercises && backup.exercises[id];
        if (!ex) return;
        const n = Math.max(1, Math.min(10, parseInt(document.getElementById('trAddSets').value, 10) || 3));
        const mn = parseInt(document.getElementById('trAddMin').value, 10) || null;
        const mx = parseInt(document.getElementById('trAddMax').value, 10) || mn;
        trackingSession.entries[id] = { exerciseName: ex.name, target: { sets: n, repsMin: mn, repsMax: mx }, sets: Array.from({ length: n }, () => ({ reps: '', weight: '', notes: '' })) };
        saveTrackingDraft();
        render();
      } else if (action === 'discard') {
        trackingSession = null;
        clearTrackingDraft();
        detailView = null;
        render();
      } else if (action === 'finish') {
        finishWorkoutTracking();
      }
    });
  });
}

/** Habits set to auto-track "workout logged" get ticked for a date once a workout or run exists on
 *  it - the phone does the same on open, this makes it immediate when logging on the website. */
function wAutoTickWorkoutHabits(dateStr) {
  if (!backup.habitLogs) backup.habitLogs = {};
  const logs = Object.values(backup.habitLogs);
  const ticked = [];
  Object.values(backup.habits || {}).forEach(h => {
    if (!h.autoTrack || h.autoTrack.source !== 'workout') return;
    if (logs.some(l => l.habitId === h.id && l.date === dateStr)) return;
    const lid = newId();
    backup.habitLogs[lid] = { id: lid, habitId: h.id, date: dateStr };
    ticked.push(h.name);
  });
  return ticked;
}

function finishWorkoutTracking() {
  const ts = trackingSession;
  const entries = Object.entries(ts.entries)
    .map(([exerciseId, e]) => ({
      exerciseId,
      exerciseName: e.exerciseName,
      sets: e.sets.filter(s => s.reps !== '' || s.weight !== '').map(s => ({ reps: s.reps === '' ? null : Number(s.reps), weight: s.weight === '' ? null : Number(s.weight), notes: s.notes || null })),
    }))
    .filter(e => e.sets.length);
  const id = newId();
  if (!backup.sessions) backup.sessions = {};
  backup.sessions[id] = { id, date: ts.date, workoutId: ts.workoutId, workoutName: ts.workoutName, color: ts.color, entries };
  recordProgramLog(id);
  wAutoTickWorkoutHabits(ts.date);
  saveAndPush();
  trackingSession = null;
  clearTrackingDraft();
  detailView = null;
  render();
}

/** Called once on boot (after sign-in) - if a tracking session was left mid-workout (tab closed,
 *  browser crashed, etc.), offer to pick it back up instead of silently losing the logged sets. */
function checkForTrackingDraft() {
  const draft = loadTrackingDraft();
  if (draft && backup.workouts[draft.workoutId]) {
    trackingSession = draft;
    showDraftBanner = true; // offer to resume, but let the user land on their normal screen first
  } else if (draft) {
    clearTrackingDraft(); // the workout it referenced no longer exists - nothing sensible to resume
  }
}

function renderDetailView() {
  const { type, id, editing } = detailView;
  if (!editing && W_TYPE_SECTION[type] && id) {
    if (activeSection !== W_TYPE_SECTION[type]) {
      activeSection = W_TYPE_SECTION[type];
      document.querySelectorAll('.nav-item[data-section]').forEach(b => b.classList.toggle('active', b.dataset.section === activeSection));
      history.replaceState({ section: activeSection }, '', `/${activeSection}`);
    }
    if (type === 'program') return renderProgramsW(id);
    if (type === 'plan') return renderPlansW(id);
    return renderWorkoutsW(id);
  }
  if (type === 'food' && !editing) { detailView = null; return renderFoodW(); }
  if (type === 'workout') return renderWorkoutPage(id, editing);
  if (type === 'plan') return renderPlanPage(id, editing);
  if (type === 'tracking') return renderTrackingPage(id);
  if (type === 'program') return renderProgramPage(id, editing);
  if (type === 'food') return renderFoodPage(id, editing);
  if (type === 'habit') return renderHabitPage(id, editing);
  return '';
}

// ---------------- Workout page ----------------

function renderWorkoutPage(id, editing) {
  const w = id ? backup.workouts[id] : { name: '', color: 'rust', exerciseIds: [] };
  if (editing) {
    const allExercises = Object.values(backup.exercises || {}).sort((a, b) => a.name.localeCompare(b.name));
    return `
      ${BackBar('Workouts')}
      <h2 class="section-title">${id ? 'Edit Workout' : 'New Workout'}</h2>
      <div style="max-width:480px;">
        <div class="field"><label>Name</label><input type="text" id="wName" value="${esc(w.name)}" placeholder="e.g. Push Day" /></div>
        <div class="field"><label>Color</label>
          <div style="display:flex;gap:8px;">
            ${COLORS.map(c => `<button type="button" class="color-swatch${w.color === c ? ' selected' : ''}" data-color="${c}" style="background:var(--${c});"></button>`).join('')}
          </div>
          <input type="hidden" id="wColor" value="${w.color}" />
        </div>
        <div class="field"><label>Exercises</label>
          <div style="display:flex;gap:8px;padding:0 0 4px 26px;font-size:10px;color:var(--text-faint);">
            <span style="flex:1;"></span><span style="width:44px;text-align:center;">Sets</span><span style="width:38px;text-align:center;">Min</span><span style="width:38px;text-align:center;">Max</span>
          </div>
          <div class="check-list" style="max-height:280px;">
            ${allExercises.length ? allExercises.map(x => {
              const t = (w.targets && w.targets[x.id]) || {};
              return `
              <label class="check-row" style="gap:8px;">
                <input type="checkbox" class="wExercise" value="${x.id}" ${w.exerciseIds.includes(x.id) ? 'checked' : ''} />
                <span class="cr-name" style="flex:1;">${esc(x.name)}</span>
                <input type="number" inputmode="numeric" class="target-input" data-target-sets="${x.id}" placeholder="-" value="${t.sets || ''}" style="width:44px;background:var(--surface-3);border:1px solid var(--border);border-radius:6px;padding:6px 2px;color:var(--text);font-size:11px;text-align:center;" />
                <input type="number" inputmode="numeric" class="target-input" data-target-repmin="${x.id}" placeholder="-" value="${t.repsMin || ''}" style="width:38px;background:var(--surface-3);border:1px solid var(--border);border-radius:6px;padding:6px 2px;color:var(--text);font-size:11px;text-align:center;" />
                <input type="number" inputmode="numeric" class="target-input" data-target-repmax="${x.id}" placeholder="-" value="${t.repsMax || ''}" style="width:38px;background:var(--surface-3);border:1px solid var(--border);border-radius:6px;padding:6px 2px;color:var(--text);font-size:11px;text-align:center;" />
              </label>`;
            }).join('') : '<p class="empty-note">No exercises exist yet.</p>'}
          </div>
          <p style="color:var(--text-dim);font-size:11px;margin-top:6px;">Sets/rep range are optional - set them and Start will pre-fill that many sets with the range shown as a hint.</p>
        </div>
        <div class="modal-actions">
          <button class="btn secondary" data-action="detail-cancel">Cancel</button>
          <button class="btn primary" data-action="workout-save">Save</button>
        </div>
      </div>
    `;
  }
  const exNames = (w.exerciseIds || []).map(eid => (backup.exercises[eid] || {}).name).filter(Boolean);
  return `
    ${BackBar('Workouts')}
    <h2 class="section-title">${esc(w.name)}</h2>
    <p style="color:var(--text-dim);font-size:13px;margin-top:-16px;margin-bottom:20px;">${exNames.length} exercise${exNames.length === 1 ? '' : 's'} ${Chip(w.color, w.color)}</p>
    <div style="display:flex;gap:10px;margin-bottom:24px;">
      <button class="add-btn" style="margin-bottom:0;" data-action="workout-start:${id}">Start</button>
      <button class="add-btn" style="margin-bottom:0;" data-action="detail-edit">Edit</button>
      ${delBtn('Delete', 'data-action="workout-delete"')}
    </div>
    <div class="modal-sub-title">Exercises</div>
    <div class="item-grid">
    ${exNames.length ? exNames.map((n, i) => `
      <div class="item-card" style="border-left:3px solid var(--${w.color});">
        <div style="display:flex;align-items:center;gap:12px;width:100%;">
          <div style="width:26px;height:26px;border-radius:8px;background:var(--${w.color});color:var(--surface-1);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0;">${i + 1}</div>
          <div class="item-name">${esc(n)}</div>
        </div>
      </div>
    `).join('') : '<p class="empty-note">No exercises in this workout.</p>'}
    </div>
  `;
}

function saveWorkoutFromForm() {
  const name = document.getElementById('wName').value.trim();
  if (!name) return;
  const color = document.getElementById('wColor').value;
  const exerciseIds = [...document.querySelectorAll('.wExercise:checked')].map(c => c.value);
  const targets = {};
  document.querySelectorAll('[data-target-sets]').forEach(input => {
    const exId = input.dataset.targetSets;
    const sets = document.querySelector(`[data-target-sets="${exId}"]`).value;
    const repsMin = document.querySelector(`[data-target-repmin="${exId}"]`).value;
    const repsMax = document.querySelector(`[data-target-repmax="${exId}"]`).value;
    if (sets || repsMin || repsMax) {
      targets[exId] = {
        sets: sets ? Number(sets) : null,
        repsMin: repsMin ? Number(repsMin) : null,
        repsMax: repsMax ? Number(repsMax) : null,
      };
    }
  });
  const id = detailView.id || newId();
  if (!backup.workouts) backup.workouts = {};
  backup.workouts[id] = { id, name, color, exerciseIds, targets };
  saveAndPush();
  detailView = { type: 'workout', id, editing: false };
  render();
}

// ---------------- Plan page ----------------

function renderPlanPage(id, editing) {
  const p = id ? backup.plans[id] : { name: '', goal: '', itemOrder: [] };
  if (editing) {
    const allWorkouts = Object.values(backup.workouts || {});
    return `
      ${BackBar('Plans')}
      <h2 class="section-title">${id ? 'Edit Plan' : 'New Plan'}</h2>
      <div style="max-width:480px;">
        <div class="field"><label>Name</label><input type="text" id="pName" value="${esc(p.name)}" placeholder="e.g. Push Pull Legs" /></div>
        <div class="field"><label>Goal (optional)</label><input type="text" id="pGoal" value="${esc(p.goal || '')}" /></div>
        <div class="field"><label>Items, in order</label>
          <div id="pItemList">${renderPlanItemRows(p.itemOrder || [])}</div>
          <div style="display:flex;gap:8px;margin-top:8px;">
            <select id="pAddWorkoutSelect" style="flex:1;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:8px 10px;color:var(--text);font-family:inherit;font-size:13px;">
              ${allWorkouts.length ? allWorkouts.map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join('') : '<option disabled>No workouts exist yet</option>'}
            </select>
            <button type="button" class="add-btn" style="margin:0;" data-action="plan-add-item">+ Add</button>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn secondary" data-action="detail-cancel">Cancel</button>
          <button class="btn primary" data-action="plan-save">Save</button>
        </div>
      </div>
    `;
  }
  const items = (p.itemOrder || [])
    .map(it => {
      const src = it.type === 'workout' ? backup.workouts[it.id] : backup.runTemplates[it.id];
      return src ? { ...src, kind: it.type, id: it.id } : null;
    })
    .filter(Boolean);
  return `
    ${BackBar('Plans')}
    <h2 class="section-title">${esc(p.name)}</h2>
    <p style="color:var(--text-dim);font-size:13px;margin-top:-16px;margin-bottom:20px;">${items.length} item${items.length === 1 ? '' : 's'}${p.goal ? ` · ${esc(p.goal)}` : ''}</p>
    <div style="display:flex;gap:10px;margin-bottom:24px;">
      ${backup.pinnedPlanId === id
        ? `<span class="chip c-habit">📌 Current plan</span>`
        : `<button class="add-btn" style="margin-bottom:0;" data-action="pin-plan:${id}">📌 Set as current</button>`}
      <button class="add-btn" style="margin-bottom:0;" data-action="detail-edit">Edit</button>
      ${delBtn('Delete', 'data-action="plan-delete"')}
    </div>
    <div class="modal-sub-title">Items, in order</div>
    <div class="item-grid">
    ${items.length ? items.map((i, idx) => `
      <div class="item-card ${i.kind === 'workout' ? 'clickable' : ''}" style="border-left:3px solid var(--${i.kind === 'workout' ? i.color : 'green'});" ${i.kind === 'workout' ? `data-open="workout:${i.id}"` : ''}>
        <div style="display:flex;align-items:center;gap:12px;width:100%;">
          <div style="width:26px;height:26px;border-radius:8px;background:var(--${i.kind === 'workout' ? i.color : 'green'});color:var(--surface-1);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0;">${idx + 1}</div>
          <div class="item-name">${esc(i.name)}</div>
          ${i.kind === 'workout' ? Chip(i.color, i.color) : Chip('run', 'green')}
        </div>
      </div>
    `).join('') : '<p class="empty-note">Empty plan.</p>'}
    </div>
  `;
}

function renderPlanItemRows(itemOrder) {
  if (!itemOrder.length) return '<p class="empty-note">No items yet.</p>';
  return itemOrder.map((it, i) => {
    const src = it.type === 'workout' ? backup.workouts[it.id] : backup.runTemplates[it.id];
    const name = src ? src.name : '(missing)';
    return `
    <div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);">
      <span style="flex:1;font-size:14px;">${esc(name)}</span>
      <button type="button" class="icon-btn" data-plan-item-action="up:${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" class="icon-btn" data-plan-item-action="down:${i}" ${i === itemOrder.length - 1 ? 'disabled' : ''}>↓</button>
      ${delBtn('Remove from plan', `data-plan-item-action="remove:${i}"`, { iconOnly: true })}
    </div>`;
  }).join('');
}

let editingItemOrder = null; // working copy of a plan's itemOrder while its edit form is open

function saveWorkoutOrPlanEditState() { /* placeholder kept for symmetry - not used directly */ }

function savePlanFromForm() {
  const name = document.getElementById('pName').value.trim();
  if (!name) return;
  const goal = document.getElementById('pGoal').value.trim();
  const id = detailView.id || newId();
  if (!backup.plans) backup.plans = {};
  backup.plans[id] = { id, name, goal, itemOrder: editingItemOrder || [] };
  saveAndPush();
  detailView = { type: 'plan', id, editing: false };
  editingItemOrder = null;
  render();
}

// ---------------- Program page ----------------

function renderProgramPage(id, editing) {
  const p = id ? backup.programs[id] : { name: '', goal: '', weeks: [] };
  if (editing) {
    const allPlans = Object.values(backup.plans || {});
    return `
      ${BackBar('Programs')}
      <h2 class="section-title">${id ? 'Edit Program' : 'New Program'}</h2>
      <div style="max-width:520px;">
        <div class="field"><label>Name</label><input type="text" id="prName" value="${esc(p.name)}" placeholder="e.g. 8-Week Comeback" /></div>
        <div class="field"><label>Goal (optional)</label><input type="text" id="prGoal" value="${esc(p.goal || '')}" /></div>
        <div class="field"><label>Weeks</label>
          <div id="prWeekList">${renderProgramWeekRows(p.weeks || [], allPlans)}</div>
          <button type="button" class="add-btn" data-action="program-add-week">+ Add week</button>
        </div>
        <div class="modal-actions">
          <button class="btn secondary" data-action="detail-cancel">Cancel</button>
          <button class="btn primary" data-action="program-save">Save</button>
        </div>
      </div>
    `;
  }
  const st = (p.weeks || []).length ? programState(p) : { weeks: [], currentIndex: -1, finished: false, finishedCount: 0 };
  const WEEK_COLORS = ['wk1', 'wk2', 'wk3', 'wk4', 'wk5'];
  const STATUS_CHIP = { done: { label: '✓ Done', color: 'green' }, skipped: { label: 'Skipped', color: 'muted' }, current: { label: 'Current', color: 'habit' }, upcoming: null };
  return `
    ${BackBar('Programs')}
    <h2 class="section-title">${esc(p.name)}</h2>
    <p style="color:var(--text-dim);font-size:13px;margin-top:-16px;margin-bottom:20px;">${(p.weeks || []).length} week${(p.weeks || []).length === 1 ? '' : 's'}${p.goal ? ` · ${esc(p.goal)}` : ''}</p>
    <div style="display:flex;gap:10px;margin-bottom:24px;">
      ${backup.pinnedProgramId === id
        ? `<span class="chip c-habit">📌 Current program</span>`
        : `<button class="add-btn" style="margin-bottom:0;" data-action="pin-program:${id}">📌 Set as current</button>`}
      <button class="add-btn" style="margin-bottom:0;" data-action="detail-edit">Edit</button>
      ${(p.weeks || []).length ? `<button class="add-btn" style="margin-bottom:0;" data-action="program-restart">Restart</button>` : ''}
      ${delBtn('Delete', 'data-action="program-delete"')}
    </div>
    ${(p.weeks || []).length ? `
      <div style="max-width:520px;margin-bottom:6px;">${ProgressBar(Math.round((st.finishedCount / p.weeks.length) * 100))}</div>
      <p style="color:var(--text-dim);font-size:12px;margin-bottom:20px;">${st.finished ? 'Finished' : `Week ${st.currentIndex + 1} of ${p.weeks.length}`} - ${st.finishedCount} / ${p.weeks.length} weeks done</p>
    ` : ''}
    <div class="modal-sub-title">Weeks</div>
    <div class="item-grid">
    ${(p.weeks || []).map((w, i) => {
      const plan = w.planId ? backup.plans[w.planId] : null;
      const ws = st.weeks[i];
      const isCurrent = ws.status === 'current';
      const color = ws.status === 'done' ? 'green' : WEEK_COLORS[i % 5];
      const doneLine = ws.totalCount && ws.status !== 'skipped'
        ? (ws.daily ? `${ws.daysDone} / ${ws.daysTotal} days done` : `${ws.doneCount} / ${ws.totalCount} done`) : '';
      return Card({
        accent: color,
        current: isCurrent,
        content: CardHeader({
          number: i + 1,
          accent: color,
          title: w.label || (plan ? plan.name : 'No plan set'),
          subtitle: w.note || '',
          chip: STATUS_CHIP[ws.status],
        }) + (doneLine ? `<div style="margin-top:8px;width:100%;color:var(--text-dim);font-size:12px;">${doneLine}</div>` : '')
          + `<div style="margin-top:10px;width:100%;display:flex;gap:14px;align-items:center;${ws.status === 'skipped' ? 'opacity:.7;' : ''}">`
          + (plan ? `<a href="#" data-open="plan:${w.planId}" style="color:var(--${color});font-size:12px;font-weight:500;display:inline-block;">Open Plan →</a>` : '')
          + (isCurrent ? `<a href="#" data-action="program-skip-week:${w.id}" style="color:var(--text-dim);font-size:12px;">Skip week</a>` : '')
          + (ws.status === 'skipped' ? `<a href="#" data-action="program-unskip-week:${w.id}" style="color:var(--text-dim);font-size:12px;">Undo skip</a>` : '')
          + `</div>`,
      });
    }).join('') || '<p class="empty-note">No weeks defined.</p>'}
    </div>
  `;
}

let editingWeeks = null; // working copy of a program's weeks array while its edit form is open

function renderProgramWeekRows(weeks, allPlans) {
  if (!weeks.length) return '<p class="empty-note">No weeks yet.</p>';
  return weeks.map((w, i) => `
    <div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:8px;">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;">
        <span class="week-num">${i + 1}</span>
        <input type="text" class="wkLabel" data-week-idx="${i}" value="${esc(w.label || '')}" placeholder="Label" style="flex:1;background:var(--surface-2);border:1px solid var(--border);border-radius:6px;padding:6px 8px;color:var(--text);font-size:13px;" />
        ${delBtn('Remove week', `data-program-remove-week="${i}"`, { iconOnly: true })}
      </div>
      <input type="text" class="wkNote" data-week-idx="${i}" value="${esc(w.note || '')}" placeholder="Note (optional)" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:6px;padding:6px 8px;color:var(--text);font-size:13px;margin-bottom:6px;" />
      <select class="wkPlan" data-week-idx="${i}" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:6px;padding:6px 8px;color:var(--text);font-size:13px;">
        <option value="">No plan</option>
        ${allPlans.map(pl => `<option value="${pl.id}" ${w.planId === pl.id ? 'selected' : ''}>${esc(pl.name)}</option>`).join('')}
      </select>
    </div>
  `).join('');
}

function saveProgramFromForm() {
  const name = document.getElementById('prName').value.trim();
  if (!name) return;
  const goal = document.getElementById('prGoal').value.trim();
  const weeks = (editingWeeks || []).map((w, i) => ({
    id: w.id || newId(), // week ids carry the program's progress, so they must survive edits
    label: document.querySelector(`.wkLabel[data-week-idx="${i}"]`).value.trim(),
    note: document.querySelector(`.wkNote[data-week-idx="${i}"]`).value.trim(),
    planId: document.querySelector(`.wkPlan[data-week-idx="${i}"]`).value || null,
  }));
  const id = detailView.id || newId();
  if (!backup.programs) backup.programs = {};
  const prev = backup.programs[id] || {};
  backup.programs[id] = { ...prev, id, name, goal, weeks, progress: prev.progress || { done: {}, skipped: [] } };
  saveAndPush();
  detailView = { type: 'program', id, editing: false };
  editingWeeks = null;
  render();
}

function wireDetailView() {
  const { type, id, editing } = detailView;
  document.querySelectorAll('[data-action="detail-back"]').forEach(b => b.onclick = closeDetailPage);
  document.querySelectorAll('[data-action="detail-cancel"]').forEach(b => b.onclick = () => { editingItemOrder = null; editingWeeks = null; wFoodOpened = null; detailView = id ? { type, id, editing: false } : null; render(); });
  document.querySelectorAll('[data-action="detail-edit"]').forEach(b => b.onclick = () => { detailView.editing = true; render(); });

  if (type === 'tracking') {
    wireTrackingPage();
    return;
  }

  if (type === 'workout') {
    if (!editing) {
      const delBtn = document.querySelector('[data-action="workout-delete"]');
      if (delBtn) delBtn.onclick = async () => {
        const ok = await confirmDelete(`Delete "${backup.workouts[id].name}"? This can't be undone.`);
        if (!ok) return;
        delete backup.workouts[id];
        saveAndPush();
        closeDetailPage();
      };
    } else {
      document.querySelectorAll('.color-swatch').forEach(sw => sw.onclick = () => {
        document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('selected'));
        sw.classList.add('selected');
        document.getElementById('wColor').value = sw.dataset.color;
      });
      const saveBtn = document.querySelector('[data-action="workout-save"]');
      if (saveBtn) saveBtn.onclick = saveWorkoutFromForm;
    }
  }

  if (type === 'plan') {
    if (!editing) {
      const delBtn = document.querySelector('[data-action="plan-delete"]');
      if (delBtn) delBtn.onclick = async () => {
        const ok = await confirmDelete(`Delete "${backup.plans[id].name}"? This can't be undone.`);
        if (!ok) return;
        delete backup.plans[id];
        saveAndPush();
        closeDetailPage();
      };
    } else {
      if (editingItemOrder === null) editingItemOrder = JSON.parse(JSON.stringify((id ? backup.plans[id].itemOrder : []) || []));
      const rerenderItemList = () => { document.getElementById('pItemList').innerHTML = renderPlanItemRows(editingItemOrder); wireItemRowButtons(); };
      function wireItemRowButtons() {
        document.querySelectorAll('[data-plan-item-action]').forEach(btn => btn.onclick = () => {
          const [act, idxStr] = btn.dataset.planItemAction.split(':');
          const idx = Number(idxStr);
          if (act === 'remove') editingItemOrder.splice(idx, 1);
          else if (act === 'up' && idx > 0) [editingItemOrder[idx - 1], editingItemOrder[idx]] = [editingItemOrder[idx], editingItemOrder[idx - 1]];
          else if (act === 'down' && idx < editingItemOrder.length - 1) [editingItemOrder[idx + 1], editingItemOrder[idx]] = [editingItemOrder[idx], editingItemOrder[idx + 1]];
          rerenderItemList();
        });
      }
      wireItemRowButtons();
      const addBtn = document.querySelector('[data-action="plan-add-item"]');
      if (addBtn) addBtn.onclick = () => {
        const sel = document.getElementById('pAddWorkoutSelect');
        if (!sel.value) return;
        editingItemOrder.push({ type: 'workout', id: sel.value });
        rerenderItemList();
      };
      const saveBtn = document.querySelector('[data-action="plan-save"]');
      if (saveBtn) saveBtn.onclick = savePlanFromForm;
    }
  }

  if (type === 'program') {
    if (!editing) {
      const delBtn = document.querySelector('[data-action="program-delete"]');
      if (delBtn) delBtn.onclick = async () => {
        const ok = await confirmDelete(`Delete "${backup.programs[id].name}"? This can't be undone.`);
        if (!ok) return;
        delete backup.programs[id];
        saveAndPush();
        closeDetailPage();
      };
      const prog = backup.programs[id];
      const restartBtn = document.querySelector('[data-action="program-restart"]');
      if (restartBtn) restartBtn.onclick = () => {
        if (!confirm(`Start "${prog.name}" again from week 1? Your logged workouts and runs stay in your history.`)) return;
        PP.restartProgram(prog); saveAndPush(); render();
      };
      document.querySelectorAll('[data-action^="program-skip-week:"]').forEach(a => a.onclick = (e) => {
        e.preventDefault();
        if (!confirm('Skip the rest of this week and move on to the next one?')) return;
        PP.ensureProgress(backup, prog, localToday());
        PP.skipWeek(prog, a.dataset.action.split(':')[1]); saveAndPush(); render();
      });
      document.querySelectorAll('[data-action^="program-unskip-week:"]').forEach(a => a.onclick = (e) => {
        e.preventDefault();
        PP.unskipWeek(prog, a.dataset.action.split(':')[1]); saveAndPush(); render();
      });
    } else {
      if (editingWeeks === null) editingWeeks = JSON.parse(JSON.stringify((id ? backup.programs[id].weeks : []) || []));
      const allPlans = Object.values(backup.plans || {});
      const rerenderWeeks = () => { document.getElementById('prWeekList').innerHTML = renderProgramWeekRows(editingWeeks, allPlans); wireWeekButtons(); };
      function wireWeekButtons() {
        document.querySelectorAll('[data-program-remove-week]').forEach(btn => btn.onclick = () => {
          editingWeeks.splice(Number(btn.dataset.programRemoveWeek), 1);
          rerenderWeeks();
        });
      }
      wireWeekButtons();
      const addWeekBtn = document.querySelector('[data-action="program-add-week"]');
      if (addWeekBtn) addWeekBtn.onclick = () => { editingWeeks.push({ label: '', note: '', planId: null }); rerenderWeeks(); };
      const saveBtn = document.querySelector('[data-action="program-save"]');
      if (saveBtn) saveBtn.onclick = saveProgramFromForm;
    }
  }

  if (type === 'habit') {
    if (!editing) {
      const delBtn = document.querySelector('[data-action="habit-delete"]');
      if (delBtn) delBtn.onclick = async () => {
        const ok = await confirmDelete(`Delete "${backup.habits[id].name}"? Its logged history goes with it.`);
        if (!ok) return;
        delete backup.habits[id];
        Object.keys(backup.habitLogs || {}).forEach(lid => { if (backup.habitLogs[lid].habitId === id) delete backup.habitLogs[lid]; });
        saveAndPush();
        closeDetailPage();
      };
    } else {
      const saveBtn = document.querySelector('[data-action="habit-save"]');
      if (saveBtn) saveBtn.onclick = saveHabitFromForm;
    }
  }

  if (type === 'food') {
    if (!editing) {
      const delBtn = document.querySelector('[data-action="food-delete"]');
      if (delBtn) delBtn.onclick = async () => {
        const ok = await confirmDelete(`Delete this food note? This can't be undone.`);
        if (!ok) return;
        delete backup.foodNotes[id];
        saveAndPush();
        closeDetailPage();
      };
    } else {
      const saveBtn = document.querySelector('[data-action="food-save"]');
      if (saveBtn) saveBtn.onclick = saveFoodFromForm;
    }
  }
}

/** A small promise-based confirm using the existing modal overlay, for delete confirmations on detail pages. */
/** The one delete / remove / discard button used everywhere on the site: trash icon, plus the
 *  label when there's room (iconOnly for tight rows). Same look as the phone's delBtn(). */
const TRASH_SVG = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
function delBtn(label, attrs = '', { iconOnly = false, block = false } = {}) {
  const cls = 'del-btn' + (iconOnly ? ' icon-only' : '') + (block ? ' block' : '');
  const aria = iconOnly ? ` aria-label="${esc(label)}" title="${esc(label)}"` : '';
  return `<button type="button" class="${cls}"${aria} ${attrs}>${TRASH_SVG}${iconOnly ? '' : `<span>${esc(label)}</span>`}</button>`;
}

function confirmDelete(message) {
  return new Promise((resolve) => {
    openDetailModal(`
      <h2>Are you sure?</h2>
      <p style="color:var(--text-dim);font-size:14px;">${esc(message)}</p>
      <div class="modal-actions">
        <button class="btn secondary" id="confirmNo">Cancel</button>
        ${delBtn('Delete', 'id="confirmYes"')}
      </div>
    `);
    document.getElementById('confirmNo').onclick = () => { closeDetailModal(); resolve(false); };
    document.getElementById('confirmYes').onclick = () => { closeDetailModal(); resolve(true); };
  });
}

function openDayDetail(dateStr) {
  const sessions = Object.values(backup.sessions || {}).filter(s => s.date === dateStr);
  const runs = Object.values(backup.runs || {}).filter(r => r.date === dateStr);
  const habitLogs = Object.values(backup.habitLogs || {}).filter(l => l.date === dateStr);
  const habitNames = habitLogs.map(l => backup.habits[l.habitId]).filter(wHabitVisible).map(h => h.name);
  openDetailModal(`
    <h2>${esc(dateStr)}</h2>
    ${sessions.map(s => `<div class="modal-item" style="display:flex;align-items:center;gap:8px;">${esc(s.workoutName)} ${Chip(s.color, s.color)}${delBtn('Delete', `data-del-session="${s.id}" style="margin-left:auto;"`)}</div>`).join('')}
    ${runs.map(r => `<div class="modal-item">${esc(r.distance)} km run${r.structure ? ` · ${esc(r.structure)}` : ''}</div>`).join('')}
    ${habitNames.length ? `<div class="modal-sub-title">Habits done</div>${habitNames.map(n => `<div class="modal-item" style="display:flex;align-items:center;gap:8px;"><svg width="16" height="16" viewBox="0 0 18 18" style="flex-shrink:0;"><rect width="18" height="18" rx="3" fill="var(--habit)"/><path d="M4.5 9l2.5 2.5L13.5 5.5" stroke="var(--surface-1)" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>${esc(n)}</div>`).join('')}` : ''}
    ${!sessions.length && !runs.length && !habitNames.length ? '<p class="empty-note">Nothing logged this day.</p>' : ''}
  `);
  document.querySelectorAll('[data-del-session]').forEach(b => b.onclick = async () => {
    const s = backup.sessions[b.dataset.delSession];
    if (!s) return;
    const ok = await confirmDelete(`Delete the ${s.workoutName} log from ${fmtDate(s.date)}? This can't be undone.`);
    if (!ok) return;
    delete backup.sessions[s.id];
    saveAndPush();
    render();
  });
}

/** Toggles today's log for a habit - adds a habitLog row if not present, removes it if it is, same rule the phone app uses. */
/** Toggles a habit's log for a specific date - adds a habitLog row if not present, removes it if
 *  it is, same rule the phone app uses. Used by both the "today" quick-toggle (Dashboard, Habits
 *  list) and the full grid, which needs to toggle any date within the visible week/month. */
function toggleHabitOnDate(habitId, dateStr) {
  const existing = Object.entries(backup.habitLogs || {}).find(([, l]) => l.habitId === habitId && l.date === dateStr);
  if (existing) {
    delete backup.habitLogs[existing[0]];
  } else {
    if (!backup.habitLogs) backup.habitLogs = {};
    backup.habitLogs[newId()] = { id: newId(), habitId, date: dateStr };
  }
  saveAndPush();
  render();
}

function toggleHabitToday(habitId) {
  toggleHabitOnDate(habitId, localToday());
}

function openWeightFormModal(id) {
  const existing = id ? backup.weightEntries[id] : null;
  const today = new Date().toISOString().slice(0, 10);
  openDetailModal(`
    <h2>${existing ? 'Edit Weight' : 'Log Weight'}</h2>
    <div class="field"><label>Date</label><input type="date" id="wgtDate" value="${existing ? existing.date : today}" /></div>
    <div class="field"><label>Weight (kg)</label><input type="number" step="0.1" id="wgtVal" value="${existing ? existing.weightKg : ''}" placeholder="e.g. 87.5" /></div>
    <div class="modal-actions">
      ${existing ? delBtn('Delete', 'id="wgtDelBtn" style="margin-right:auto;"') : ''}
      <button class="btn secondary" id="wgtCancelBtn">Cancel</button>
      <button class="btn primary" id="wgtSaveBtn">Save</button>
    </div>
  `);
  document.getElementById('wgtCancelBtn').onclick = closeDetailModal;
  document.getElementById('wgtSaveBtn').onclick = () => {
    const date = document.getElementById('wgtDate').value || today;
    const val = parseFloat(document.getElementById('wgtVal').value);
    if (!val || val <= 0) return;
    if (!backup.weightEntries) backup.weightEntries = {};
    // one entry per date, same rule as the phone app - overwrite rather than duplicate
    const dupe = Object.entries(backup.weightEntries).find(([wid, w]) => w.date === date && wid !== id);
    if (dupe) backup.weightEntries[dupe[0]].weightKg = val;
    else if (existing) existing.weightKg = val;
    else { const wid = newId(); backup.weightEntries[wid] = { id: wid, date, weightKg: val }; }
    saveAndPush();
    closeDetailModal();
    render();
  };
  if (existing) {
    document.getElementById('wgtDelBtn').onclick = () => {
      delete backup.weightEntries[id];
      saveAndPush();
      closeDetailModal();
      render();
    };
  }
}

function renderHabitPage(id, editing) {
  const h = id ? backup.habits[id] : { name: '', intervalDays: null };
  if (editing) {
    return `
      ${BackBar('Habits')}
      <h2 class="section-title">${id ? 'Edit Habit' : 'New Habit'}</h2>
      <div style="max-width:420px;">
        <div class="field"><label>Name</label><input type="text" id="hName" value="${esc(h.name)}" placeholder="e.g. 10k steps" /></div>
        <div class="field"><label>Repeats every (optional)</label>
          <input type="number" id="hInterval" placeholder="every day" value="${h.intervalDays || ''}" style="width:100px;" /> days
          <p style="color:var(--text-faint);font-size:12px;margin-top:6px;">Leave blank for a normal daily habit. Set a number for something like a supplement you only take every few days.</p>
        </div>
        <div class="field"><label>Or: target per week (optional)</label>
          <input type="number" id="hWeekly" min="1" max="6" placeholder="7" value="${h.weeklyTarget || ''}" style="width:100px;" /> days per week
          <p style="color:var(--text-faint);font-size:12px;margin-top:6px;">E.g. 5 for training: 5 of 7 days counts as 100%. Overrides "repeats every".</p>
        </div>
        <div class="field"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" id="hPrivate" ${h.private ? 'checked' : ''} style="width:auto;" /> Private habit</label>
          <p style="color:var(--text-faint);font-size:12px;margin-top:6px;">Hidden everywhere while "Hide private habits" is on in Settings (per device). Nothing is deleted.</p>
        </div>
        <div class="modal-actions">
          <button class="btn secondary" data-action="detail-cancel">Cancel</button>
          <button class="btn primary" data-action="habit-save">Save</button>
        </div>
      </div>
    `;
  }
  const score = habitConsistencyScore(h);
  return `
    ${BackBar('Habits')}
    <h2 class="section-title">${esc(h.name)}</h2>
    <p style="color:var(--text-dim);font-size:13px;margin-top:-16px;margin-bottom:20px;">${h.weeklyTarget ? `${h.weeklyTarget}x per week` : h.intervalDays ? `Every ${h.intervalDays} days` : 'Daily'} · ${score}% consistent (last 60 days)</p>
    <div style="display:flex;gap:10px;">
      <button class="add-btn" style="margin-bottom:0;" data-action="detail-edit">Edit</button>
      ${delBtn('Delete', 'data-action="habit-delete"')}
    </div>
  `;
}

function saveHabitFromForm() {
  const name = document.getElementById('hName').value.trim();
  if (!name) return;
  const intervalVal = document.getElementById('hInterval').value;
  const weeklyVal = parseInt(document.getElementById('hWeekly').value, 10);
  const weeklyTarget = weeklyVal >= 1 && weeklyVal <= 6 ? weeklyVal : null;
  const intervalDays = intervalVal && !weeklyTarget ? parseInt(intervalVal, 10) : null;
  const id = detailView.id || newId();
  if (!backup.habits) backup.habits = {};
  const prev = backup.habits[id] || { createdAt: localToday() };
  if (backup.habits[id]) recordIntervalChange(prev, intervalDays, localToday());
  backup.habits[id] = { ...prev, id, name, intervalDays: intervalDays && intervalDays > 1 ? intervalDays : null, weeklyTarget };
  if (document.getElementById('hPrivate') && document.getElementById('hPrivate').checked) backup.habits[id].private = true; else delete backup.habits[id].private;
  saveAndPush();
  detailView = { type: 'habit', id, editing: false };
  render();
}

function renderFoodPage(id, editing) {
  const n = id ? backup.foodNotes[id] : { date: new Date().toISOString().slice(0, 10), text: '', calories: null, protein: null, carbs: null, fat: null };
  if (editing && id && (!wFoodOpened || wFoodOpened.id !== id)) wFoodOpened = JSON.parse(JSON.stringify(n)); // to merge in changes from the phone made while editing
  if (editing) {
    return `
      ${BackBar('Food')}
      <h2 class="section-title">${id ? 'Edit Note' : 'New Food Note'}</h2>
      <div style="max-width:640px;">
        <div class="field"><label>Date</label><input type="date" id="fnDate" value="${n.date}" /></div>
        <div class="field"><label>What did you eat?</label><textarea id="fnText" style="min-height:180px;">${esc(n.text)}</textarea></div>
        ${AI.getFoodMode() === 'ai' ? `<div class="w-ai-est">${AI.aiReady() ? `<button class="w-btn" data-action="food-ai-edit">✦ Estimate with ${esc(AI.aiLabel())}</button><span class="w-dim" id="aiEstOut"></span>` : `<span class="w-dim">AI estimates aren't set up in this browser yet. <a class="w-link" data-open="tab:settings">Set up</a></span>`}</div>` : ''}
        <div class="field" ${AI.getFoodMode() === 'text' ? 'hidden' : ''}><label>Macros (all optional)</label>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;">
            <div><input type="number" id="fnCal" placeholder="kcal" value="${n.calories != null ? n.calories : ''}" /></div>
            <div><input type="number" id="fnProtein" placeholder="protein g" value="${n.protein != null ? n.protein : ''}" /></div>
            <div><input type="number" id="fnCarbs" placeholder="carbs g" value="${n.carbs != null ? n.carbs : ''}" /></div>
            <div><input type="number" id="fnFat" placeholder="fat g" value="${n.fat != null ? n.fat : ''}" /></div>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn secondary" data-action="detail-cancel">Cancel</button>
          <button class="btn primary" data-action="food-save">Save</button>
        </div>
      </div>
    `;
  }
  const macros = [];
  if (n.calories != null) macros.push(`${n.calories} kcal`);
  if (n.protein != null) macros.push(`${n.protein}g protein`);
  if (n.carbs != null) macros.push(`${n.carbs}g carbs`);
  if (n.fat != null) macros.push(`${n.fat}g fat`);
  return `
    ${BackBar('Food')}
    <h2 class="section-title">${esc(n.date)}</h2>
    <div style="display:flex;gap:10px;margin-bottom:24px;">
      <button class="add-btn" style="margin-bottom:0;" data-action="detail-edit">Edit</button>
      ${delBtn('Delete', 'data-action="food-delete"')}
    </div>
    <p style="white-space:pre-wrap;font-size:15px;line-height:1.6;max-width:640px;">${esc(n.text)}</p>
    ${macros.length ? `<div style="margin-top:16px;display:flex;gap:6px;flex-wrap:wrap;">${macros.map(m => `<span class="chip" style="background:var(--surface-3);color:var(--text-dim);">${esc(m)}</span>`).join('')}</div>` : ''}
  `;
}

let wFoodOpened = null;
function saveFoodFromForm() {
  const text = document.getElementById('fnText').value.trim();
  if (!text) return;
  const date = document.getElementById('fnDate').value || new Date().toISOString().slice(0, 10);
  const num = (v) => (v === '' ? null : Number(v));
  const id = detailView.id || newId();
  if (!backup.foodNotes) backup.foodNotes = {};
  const prev = backup.foodNotes[id];
  let edited = {
    id, date, text,
    calories: num(document.getElementById('fnCal').value),
    protein: num(document.getElementById('fnProtein').value),
    carbs: num(document.getElementById('fnCarbs').value),
    fat: num(document.getElementById('fnFat').value),
  };
  // AI on: numbers changed by hand make them yours (AI stops touching this day); otherwise keep the per-line cache
  const handTyped = prev ? W_MAC.some(k => (edited[k] ?? null) !== (prev[k] ?? null)) : W_MAC.some(k => edited[k] != null);
  if (prev && prev.aiLines) edited.aiLines = prev.aiLines;
  if ((prev && prev.macrosManual) || (wFoodAIOn() && handTyped)) edited.macrosManual = true;
  const now = backup.foodNotes[id];
  if (wFoodOpened && wFoodOpened.id === id && now && JSON.stringify(now) !== JSON.stringify(wFoodOpened)) edited = mergeFoodNote(wFoodOpened, edited, now);
  wFoodOpened = null;
  backup.foodNotes[id] = edited;
  normalizeFoodNotes(backup); // moved onto a day that already has a note: combine them
  saveAndPush();
  detailView = null;
  render();
  if (wFoodAIOn() && backup.foodNotes[id] && wFoodNeedsEstimate(backup.foodNotes[id])) wFoodAuto(id);
}

/** A minimal, dependency-free SVG line chart. points = [{x: label, y: number}], sorted ascending by x. */
function lineChartSvg(points, { width = 640, height = 220, color = 'var(--habit)', unit = '', fixedRange = null, caption = '' } = {}) {
  if (!points.length) return '<p class="empty-note">Not enough data yet.</p>';
  if (points.length === 1) return `<p class="empty-note">Only one data point so far (${esc(points[0].y)}${esc(unit)}) - need at least two to draw a trend.</p>`;
  const pad = 34;
  const ys = points.map(p => p.y);
  const minY = fixedRange ? fixedRange[0] : Math.min(...ys);
  const maxY = fixedRange ? fixedRange[1] : Math.max(...ys);
  const range = (maxY - minY) || 1;
  const stepX = (width - pad * 2) / (points.length - 1);
  const coords = points.map((p, i) => {
    const x = pad + i * stepX;
    const y = height - pad - ((p.y - minY) / range) * (height - pad * 2);
    return { x, y, label: p.x, value: p.y };
  });
  const path = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const dots = coords.map(c => `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.5" fill="${color}"><title>${esc(c.label)}: ${esc(c.value)}${esc(unit)}</title></circle>`).join('');
  const firstLabel = coords[0].label, lastLabel = coords[coords.length - 1].label;
  // Three horizontal reference gridlines (min/mid/max of the actual scale) so the chart is
  // readable on its own - no guessing what a line's height means, given real numbers appear.
  const gridVals = [minY, (minY + maxY) / 2, maxY];
  const grid = gridVals.map(v => {
    const gy = height - pad - ((v - minY) / range) * (height - pad * 2);
    return `<line x1="${pad}" y1="${gy.toFixed(1)}" x2="${width - pad}" y2="${gy.toFixed(1)}" stroke="var(--border)" stroke-width="1"/>
            <text x="${pad - 6}" y="${(gy + 3).toFixed(1)}" fill="var(--text-faint)" font-size="10" font-family="var(--font-mono)" text-anchor="end">${Math.round(v)}${esc(unit)}</text>`;
  }).join('');
  return `
    ${caption ? `<p style="color:var(--text-dim);font-size:12px;margin:0 0 10px;">${esc(caption)}</p>` : ''}
    <svg viewBox="0 0 ${width} ${height}" style="width:100%;max-width:${width}px;height:auto;">
      ${grid}
      <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}
      <text x="${pad}" y="${height - 6}" fill="var(--text-faint)" font-size="11" font-family="var(--font-mono)">${esc(firstLabel)}</text>
      <text x="${width - pad}" y="${height - 6}" fill="var(--text-faint)" font-size="11" font-family="var(--font-mono)" text-anchor="end">${esc(lastLabel)}</text>
    </svg>`;
}

/**
 * Interval-aware habit consistency, as a single percentage. A habit due every N days is judged
 * against how many times it *should* have happened in the window (window-length / N), not
 * against daily expectations - so a 5-day-interval habit logged exactly on schedule scores 100%,
 * the same as a daily habit logged every day, rather than being penalized for "missing" the days
 * in between it was never supposed to happen on.
 */
/** A habit due every N days isn't "missed" on a day it isn't actually due - used everywhere a
 *  percentage would otherwise wrongly count an interval habit as needing to happen daily. */
/* Private habits: hidden on this browser while "Hide private habits" is on (Settings). Same
 * localStorage key as the phone's uiPreferences.js; per device, never synced. */
const W_HIDE_PRIVATE_KEY = 'ironlog_hide_private_habits';
function wHidePrivate() { try { return localStorage.getItem(W_HIDE_PRIVATE_KEY) === 'true'; } catch (e) { return false; } }
function wHabitVisible(h) { return !!h && !(h.private && wHidePrivate()); }
/** Habits to show (private ones left out while hidden). */
function wHabits() { return Object.values(backup.habits || {}).filter(wHabitVisible); }

/* "N times per week" habits: once the week's target is reached, the remaining unlogged days of that
 * Monday-Sunday week are rest days - not due, not counted, shown as × (same rule as the phone). */
function wMondayOf(ds) { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); }
function isHabitRestDay(habit, dateStr, sortedLogDates) {
  if (!habit.weeklyTarget || habit.weeklyTarget >= 7 || !sortedLogDates || sortedLogDates.includes(dateStr)) return false;
  const mon = wMondayOf(dateStr), e = new Date(mon + 'T00:00:00Z'); e.setUTCDate(e.getUTCDate() + 6);
  const sun = e.toISOString().slice(0, 10);
  return new Set(sortedLogDates.filter(d => d >= mon && d <= sun)).size >= habit.weeklyTarget;
}
function isHabitDueOn(habit, dateStr, sortedLogDates) {
  if (habit.weeklyTarget && habit.weeklyTarget < 7) return !isHabitRestDay(habit, dateStr, sortedLogDates);
  if (!habit.intervalDays || habit.intervalDays <= 1) return true;
  if (sortedLogDates.includes(dateStr)) return true;
  const priorLogs = sortedLogDates.filter(d => d < dateStr);
  if (!priorLogs.length) return true;
  const last = priorLogs[priorLogs.length - 1];
  const elapsed = Math.round((new Date(dateStr) - new Date(last)) / 86400000);
  return elapsed >= habit.intervalDays;
}

/* ---------------------------------------------------------------
 * Interval history
 * Changing a habit's interval (e.g. D3K2 from every 5 to every 3 days)
 * must not rewrite the past: days before the change are scored against
 * the old interval, days after against the new one. Each habit can carry
 * `intervalHistory: [{ from: 'YYYY-MM-DD', days: N }, ...]`, sorted by
 * `from`. Habits without it simply use their current interval for all time.
 * --------------------------------------------------------------- */
function normInterval(n) { return n && n > 1 ? n : 1; }

/** The interval (in days) that was in effect for this habit on a given date. */
function intervalOn(habit, dateStr) {
  // "N times per week" habits (e.g. Exercise 5x/week) expect 5/7 of a log per day, so hitting
  // the weekly target reads 100% - expressed here as an average interval of 7/N days
  if (habit.weeklyTarget && habit.weeklyTarget < 7) return 7 / habit.weeklyTarget;
  const hist = habit.intervalHistory;
  if (!hist || !hist.length) return normInterval(habit.intervalDays);
  let days = hist[0].days;
  for (const seg of hist) { if (seg.from <= dateStr) days = seg.days; else break; }
  return normInterval(days);
}

/** How many times the habit should have been done between two dates (inclusive), with each
 *  day counted against the interval in effect on that day - a 5-day habit contributes 1/5 per day. */
function expectedOccurrences(habit, fromStr, toStr) {
  let total = 0;
  const d = new Date(fromStr + 'T00:00:00Z');
  for (let i = 0; i < 3660; i++) {
    const ds = d.toISOString().slice(0, 10);
    if (ds > toStr) break;
    total += 1 / intervalOn(habit, ds);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return total;
}

/** Call before changing habit.intervalDays: appends the new interval to the history, starting
 *  at dateStr. The first change seeds the history with the old interval from createdAt. A second
 *  change on the same day replaces the first instead of stacking. */
function recordIntervalChange(habit, newInterval, dateStr) {
  const oldDays = normInterval(habit.intervalDays);
  const newDays = normInterval(newInterval);
  const hist = habit.intervalHistory && habit.intervalHistory.length
    ? habit.intervalHistory
    : [{ from: habit.createdAt || dateStr, days: oldDays }];
  if (oldDays === newDays) return;
  const kept = hist.filter(seg => seg.from < dateStr);
  if (!kept.length) kept.push({ from: hist[0].from, days: newDays });
  else if (kept[kept.length - 1].days !== newDays) kept.push({ from: dateStr, days: newDays });
  habit.intervalHistory = kept;
}

/** One-off backfill: D3K2 went from every 5 to every 3 days on 2026-10-12, before interval
 *  history existed, so its history is reconstructed here. Safe to run any number of times. */
function migrateIntervalHistory(data) {
  const d3 = data && data.habits && data.habits['7118bd41-2ce1-4c2e-97b5-b29648cf7830'];
  if (d3 && !d3.intervalHistory && d3.intervalDays === 3) {
    d3.intervalHistory = [{ from: d3.createdAt || '2026-08-11', days: 5 }, { from: '2026-10-12', days: 3 }];
  }
  // One-off: Exercise counts as fully consistent at 5 days per week (rest days are planned)
  const ex = data && data.habits && data.habits['1cd82f1c-d6f9-490c-89b7-9c17bd050945'];
  if (ex && ex.weeklyTarget === undefined) ex.weeklyTarget = 5;
}

function habitConsistencyScore(habit, windowDays = 60) {
  const logs = Object.values(backup.habitLogs || {}).filter(l => l.habitId === habit.id).map(l => l.date).sort();
  if (!logs.length) return 0;
  const today = new Date();
  const firstLog = new Date(logs[0] + 'T00:00:00');
  const daysTracked = Math.max(1, Math.round((today - firstLog) / 86400000) + 1);
  const window = Math.min(daysTracked, windowDays);
  const windowStartStr = new Date(today.getTime() - (window - 1) * 86400000).toISOString().slice(0, 10);
  const logsInWindow = logs.filter(d => d >= windowStartStr).length;
  const expected = Math.max(1, Math.round(expectedOccurrences(habit, windowStartStr, today.toISOString().slice(0, 10))));
  return Math.min(100, Math.round((logsInWindow / expected) * 100));
}

/** Weekly average consistency across all habits, for the last 8 weeks - the "progression graph" for habits. */
function habitConsistencyChart(width) {
  const habits = wHabits();
  if (!habits.length) return '<p class="empty-note">No habits yet.</p>';
  const allLogs = Object.values(backup.habitLogs || {});
  const points = [];
  for (let w = 7; w >= 0; w--) {
    const end = new Date();
    end.setDate(end.getDate() - w * 7);
    const start = new Date(end);
    start.setDate(start.getDate() - 6);
    const startStr = start.toISOString().slice(0, 10);
    const endStr = end.toISOString().slice(0, 10);
    let totalScore = 0;
    habits.forEach(h => {
      const expected = Math.max(0.5, expectedOccurrences(h, startStr, endStr)); // e.g. a 5-day habit expects 1.4 occurrences in a 7-day week
      const actual = allLogs.filter(l => l.habitId === h.id && l.date >= startStr && l.date <= endStr).length;
      totalScore += Math.min(1, actual / expected);
    });
    points.push({ x: `wk ${8 - w}`, y: Math.round((totalScore / habits.length) * 100) });
  }
  return lineChartSvg(points, { width, color: 'var(--habit)', unit: '%', fixedRange: [0, 100], caption: 'Average weekly consistency across all habits.' });
}

/** Two circular progress rings - today's habit completion, and this week's interval-aware consistency. */
/* =====================================================================
 * Dashboard ("Today"), Mac look (Nov 2026). Same content as the phone's
 * Today screen: today's ring + tiles, up next (with the unfinished
 * workout's Resume/Discard), habits, this week, weight, totals.
 * ===================================================================== */
const DASH_ICON = {
  run: '<path d="M2 15h3l2-6 3 11 2.5-9 2 5H21"/>',
  dumbbell: '<path d="M2.5 12h2M19.5 12h2M6 12h12M6 8v8M18 8v8"/>',
  check: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="m8 12 3 3 5-6"/>',
  flame: '<path d="M12 21c4.4 0 7.5-3 7.5-7.2 0-4.5-3.6-6.6-4.5-10.8-1.8 1.8-2.4 3.9-2.1 6-1.5-1-3-2.2-3.7-4C7 7.3 4.5 10 4.5 13.8 4.5 18 7.6 21 12 21z"/>',
  scale: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 10a5 5 0 0 1 7 0L12 13"/>',
  food: '<path d="M4 12h16a8 6 0 0 1-16 0z"/><path d="M9 12V8M12 12V6M15 12V8"/>',
};
function dashIcon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${DASH_ICON[name]}</svg>`;
}
function dashAddDays(ds, n) {
  const d = new Date(ds + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function dashMonday(ds) {
  const d = new Date(ds + 'T00:00:00');
  return dashAddDays(ds, -((d.getDay() + 6) % 7));
}
/** Same 5-color week cycle as the Habits screen and the phone (reference Monday 2024-01-01). */
function dashWeekColor(ds) {
  const weeks = Math.round((new Date(dashMonday(ds) + 'T00:00:00') - new Date('2024-01-01T00:00:00')) / 604800000);
  return `var(--wk${(((weeks % 5) + 5) % 5) + 1})`;
}
function dashShortDate(ds) {
  return new Date(ds + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Share of due habits done on a date (0..1), or null when nothing was due. */
function dashDayFraction(habits, logDates, ds) {
  const due = habits.filter(h => isHabitDueOn(h, ds, logDates.get(h.id)));
  if (!due.length) return null;
  return due.filter(h => logDates.get(h.id).includes(ds)).length / due.length;
}

function dashRing(pct) {
  const r = 26, c = 2 * Math.PI * r, off = c * (1 - Math.min(100, pct) / 100);
  return `<svg class="dash-ring" viewBox="0 0 64 64">
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--accent-soft)" stroke-width="7"/>
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--habit)" stroke-width="7" stroke-linecap="round"
      stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 32 32)"/>
  </svg>`;
}

/** Soft area chart for the weight card. */
function dashWeightChart(entries) {
  if (entries.length < 2) return `<p class="dash-empty">Log a second weight to see a trend.</p>`;
  const W = 600, H = 130, padX = 14, top = 10, bottom = 22;
  const ys = entries.map(e => e.weightKg);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
  const pts = entries.map((e, i) => ({
    x: padX + i * (W - padX * 2) / (entries.length - 1),
    y: top + (hi - e.weightKg) / (hi - lo) * (H - top - bottom),
    e,
  }));
  const line = 'M' + pts.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L');
  const area = `${line} L${pts[pts.length - 1].x.toFixed(1)} ${H - bottom} L${pts[0].x.toFixed(1)} ${H - bottom} Z`;
  const grid = [top, (top + H - bottom) / 2, H - bottom].map(y => `<line x1="${padX}" x2="${W - padX}" y1="${y}" y2="${y}" stroke="var(--sep)"/>`).join('');
  const step = Math.max(1, Math.ceil(pts.length / 6));
  const labels = pts.filter((_, i) => i % step === 0 || i === pts.length - 1)
    .map(p => `<span style="left:${(p.x / W * 100).toFixed(2)}%">${esc(dashShortDate(p.e.date))}</span>`).join('');
  const last = pts[pts.length - 1];
  const tips = pts.map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="9" fill="transparent"><title>${esc(dashShortDate(p.e.date))}: ${esc(p.e.weightKg)} kg</title></circle>`).join('');
  return `<div class="dash-chart">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs><linearGradient id="dashWg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a259ff" stop-opacity=".28"/><stop offset="1" stop-color="#a259ff" stop-opacity="0"/></linearGradient></defs>
      ${grid}<path d="${area}" fill="url(#dashWg)"/>
      <path d="${line}" fill="none" stroke="var(--habit)" stroke-width="2" stroke-linejoin="round" />
      ${tips}
    </svg>
    <i class="dash-dot" style="left:${(last.x / W * 100).toFixed(2)}%;top:${(last.y / H * 100).toFixed(2)}%"></i>
    <div class="dash-xlabels">${labels}</div>
  </div>`;
}

/** The "Up next" card: pinned program's next item, or the pinned plan, plus the unfinished workout. */
function dashUpNext(today) {
  const draft = trackingSession && backup.workouts[trackingSession.workoutId] ? trackingSession : null;
  let draftSameAsNext = false;
  {
    const pid = getCurrentProgramId(), pr = pid ? backup.programs[pid] : null;
    if (draft && pr && (pr.weeks || []).length) {
      const st0 = programState(pr);
      const it0 = st0.currentIndex === -1 ? null : PP.nextItem(st0.weeks[st0.currentIndex]);
      draftSameAsNext = !!(it0 && it0.type === 'workout' && it0.id === draft.workoutId);
    }
  }
  const draftRow = draft ? `
    <div class="dash-row" style="margin-top:12px">
      <div class="dash-state"><i></i>${draftSameAsNext ? '' : `${esc(draft.workoutName)}: `}${draft.date === today ? 'Started today' : `Started ${esc(dashShortDate(draft.date))}`}, not finished</div>
      <div class="dash-sp"></div>
      <button class="mbtn ghost" data-action="dash-discard">Discard</button>
      <button class="mbtn pri" data-action="dash-resume">Resume</button>
    </div>` : '';

  const programId = getCurrentProgramId();
  const program = programId ? backup.programs[programId] : null;
  if (program && (program.weeks || []).length) {
    const st = programState(program);
    if (st.currentIndex === -1) {
      return `<div class="dash-lbl">Program<span class="r" data-open="program:${programId}">${esc(program.name)}</span></div>
        <h3>Program finished</h3><div class="dash-sub">All ${program.weeks.length} weeks done. Pick or restart a program.</div>${draftRow}`;
    }
    const ws = st.weeks[st.currentIndex];
    const item = PP.nextItem(ws);
    let title = 'Done for this week', sub = 'Nice work', startBtn = '';
    if (ws.daily && !item) { title = 'Done for today'; }
    if (item) {
      if (item.type === 'workout') {
        const w = backup.workouts[item.id];
        const n = (w.exerciseIds || []).length;
        title = w.name; sub = `${n} exercise${n === 1 ? '' : 's'}`;
        if (!draft) startBtn = `<button class="mbtn pri" data-action="workout-start:${item.id}">Start</button>`;
      } else {
        const r = (backup.runTemplates || {})[item.id];
        title = r ? r.name : 'Run'; sub = r && r.goal ? r.goal : 'Run';
        if (!draft) startBtn = `<button class="mbtn pri" data-action="add-run">Log run</button>`;
      }
    }
    const pct = ws.daily
      ? Math.round(ws.daysDone / ws.daysTotal * 100)
      : (ws.totalCount ? Math.round(ws.doneCount / ws.totalCount * 100) : 0);
    const progressText = ws.daily ? `${ws.daysDone} of ${ws.daysTotal} days this week` : `${ws.doneCount} of ${ws.totalCount} done this week`;
    return `
      <div class="dash-lbl">Up next · Week ${st.currentIndex + 1} of ${program.weeks.length}<span class="r" data-open="program:${programId}">${esc(program.name)}</span></div>
      <div class="dash-row" style="align-items:flex-end">
        <div style="min-width:0"><h3>${esc(title)}</h3><div class="dash-sub">${esc(sub)}</div></div>
        <div class="dash-sp"></div>${startBtn}
      </div>
      ${draftRow}
      <div class="dash-bar"><b style="width:${Math.max(pct, 2)}%"></b></div>
      <div class="dash-sub" style="margin-top:6px">${esc(progressText)}</div>`;
  }
  const planId = getCurrentPlanId();
  const plan = planId ? backup.plans[planId] : null;
  if (plan) {
    const n = (plan.itemOrder || []).length;
    return `<div class="dash-lbl">Current plan<span class="r" data-open="plan:${planId}">Open</span></div>
      <h3>${esc(plan.name)}</h3><div class="dash-sub">${n} item${n === 1 ? '' : 's'}${plan.goal ? ` · ${esc(plan.goal)}` : ''}</div>${draftRow}`;
  }
  return `<div class="dash-lbl">Up next<span class="r" data-open="tab:programs">Programs</span></div>
    <h3>No program pinned</h3><div class="dash-sub">Pin one under Programs to see your next workout here.</div>${draftRow}`;
}

function renderDashboard() {
  const today = localToday();
  const allLogs = Object.values(backup.habitLogs || {});
  const habits = wHabits().sort((a, b) => a.name.localeCompare(b.name));
  const logDates = new Map(habits.map(h => [h.id, allLogs.filter(l => l.habitId === h.id).map(l => l.date).sort()]));
  const isDone = (h, ds) => logDates.get(h.id).includes(ds);
  const weekColor = dashWeekColor(today);

  // ---- today (same counting as the phone: workout + due habits + food)
  const dueHabits = habits.filter(h => isHabitDueOn(h, today, logDates.get(h.id)));
  const habitsDone = dueHabits.filter(h => isDone(h, today)).length;
  const workoutDone = Object.values(backup.sessions || {}).some(s => s.date === today) || Object.values(backup.runs || {}).some(r => r.date === today);
  const workoutActive = !workoutDone && trackingSession && trackingSession.date === today;
  const todaysFood = Object.values(backup.foodNotes || {}).filter(n => n.date === today);
  const done = (workoutDone ? 1 : 0) + habitsDone + (todaysFood.length ? 1 : 0);
  const total = dueHabits.length + 2;
  const pct = Math.round(done / total * 100);
  const foodTile = todaysFood.length
    ? `<div class="v clickable" data-action="edit-food:${todaysFood[0].id}" title="${esc(todaysFood.map(n => n.text).join('\n'))}">${todaysFood.length} note${todaysFood.length === 1 ? '' : 's'}</div>`
    : `<div class="v m">Nothing yet</div>`;

  // ---- habits list
  const habitRows = habits.map(h => {
    const doneToday = isDone(h, today);
    const due = dueHabits.includes(h);
    let meta = h.autoTrack ? 'auto' : '';
    if (!due && !doneToday) {
      const dates = logDates.get(h.id).filter(d => d < today);
      const last = dates[dates.length - 1];
      const left = last ? Math.max(1, Math.ceil(intervalOn(h, today) - dayDiff(last, today))) : null;
      meta = left ? `in ${left}d` : 'not due';
    }
    return `<div class="dash-habit${due || doneToday ? '' : ' nd'}" data-action="toggle-habit:${h.id}">
      <span class="dash-ck${doneToday ? ' on' : ''}" style="--wk:${weekColor}"></span>
      <span class="n">${esc(h.name)}</span>${meta ? `<span class="meta">${esc(meta)}</span>` : ''}
    </div>`;
  }).join('');

  // ---- this week (Mon..Sun) and this month
  const monday = dashMonday(today);
  const fractions = [];
  const dayCols = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((letter, i) => {
    const ds = dashAddDays(monday, i);
    if (ds > today) return `<div class="dash-day"><s></s>${letter}</div>`;
    const f = dashDayFraction(habits, logDates, ds);
    if (f !== null) fractions.push(f);
    const h = f === null ? 0 : Math.round(f * 100);
    return `<div class="dash-day${ds === today ? ' t' : ''}" title="${esc(dashShortDate(ds))}: ${f === null ? 'nothing due' : h + '%'}"><s><b style="height:${h}%;background:${weekColor}"></b></s>${letter}</div>`;
  }).join('');
  const weekPct = fractions.length ? Math.round(fractions.reduce((a, b) => a + b, 0) / fractions.length * 100) : 0;
  const monthFr = [];
  for (let ds = today.slice(0, 8) + '01'; ds <= today; ds = dashAddDays(ds, 1)) {
    const f = dashDayFraction(habits, logDates, ds);
    if (f !== null) monthFr.push(f);
  }
  const monthPct = monthFr.length ? Math.round(monthFr.reduce((a, b) => a + b, 0) / monthFr.length * 100) : 0;

  // ---- weight
  const weights = Object.values(backup.weightEntries || {}).sort((a, b) => a.date.localeCompare(b.date));
  const recent = weights.slice(-14);
  const latest = weights[weights.length - 1];
  let delta = '';
  if (recent.length >= 2) {
    const d = Math.round((latest.weightKg - recent[0].weightKg) * 10) / 10;
    delta = `<span class="dash-delta ${d > 0 ? 'up' : ''}">${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)} kg since ${esc(dashShortDate(recent[0].date))}</span>`;
  }

  // ---- totals
  const totalKm = Object.values(backup.runs || {}).reduce((s, r) => s + (parseFloat(r.distance) || 0), 0);
  const totalSessions = Object.keys(backup.sessions || {}).length;
  const longest = habits
    .filter(h => !h.weeklyTarget && !(h.intervalDays > 1))
    .reduce((m, h) => { const a = habitAllTime(h, logDates.get(h.id), today); return a && a.longest > m ? a.longest : m; }, 0);

  const longDate = new Date(today + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return `
  <div class="dash">
    <div class="dash-head">
      <div><h1>Today</h1><p>${esc(longDate)}</p></div>
      <div class="dash-sp"></div>
      <button class="mbtn" data-action="add-weight">${dashIcon('scale')}Log weight</button>
      <button class="mbtn" data-action="add-food">${dashIcon('food')}Add food</button>
    </div>
    ${seasonCardW()}
    <div class="dash-grid">
      <section class="dash-card d-today">
        ${dashRing(pct)}
        <div class="dash-pct"><div class="big">${pct}%</div><div class="dash-sub">${done} of ${total} done today</div></div>
        <div class="dash-tiles">
          <div class="dash-tile">${triIconW('workouts')}<div class="dash-sub">Workout</div>${workoutDone ? '<div class="v ok">Done</div>' : workoutActive ? '<div class="v warn">In progress</div>' : '<div class="v m">Not yet</div>'}</div>
          <div class="dash-tile">${triIconW('habits')}<div class="dash-sub">Habits</div><div class="v">${habitsDone} of ${dueHabits.length}</div></div>
          <div class="dash-tile">${triIconW('food')}<div class="dash-sub">Food</div>${foodTile}</div>
        </div>
      </section>
      <section class="dash-card d-next">${dashUpNext(today)}</section>
      <section class="dash-card d-habits">
        <div class="dash-lbl">Habits<span class="r" data-open="tab:habits">See all</span></div>
        ${habits.length ? `<div class="dash-hl">${habitRows}</div>` : `<p class="dash-empty">No habits yet. Add some under Habits.</p>`}
      </section>
      <section class="dash-card d-week">
        <div class="dash-lbl">This week<span class="r" data-open="tab:habits">Habits</span></div>
        <div class="dash-row" style="align-items:baseline;gap:8px;margin-top:8px"><div class="big">${weekPct}%</div><div class="dash-sub">${monthPct}% this month</div></div>
        <div class="dash-days">${dayCols}</div>
      </section>
      <section class="dash-card d-weight">
        <div class="dash-lbl">Weight<span class="r" data-action="jump-weight">History</span></div>
        ${latest ? `
          <div class="dash-row" style="align-items:baseline;gap:10px;margin-top:8px;flex-wrap:wrap">
            <div class="big">${esc(latest.weightKg)} kg</div>${delta}<div class="dash-sp"></div>
            <span class="dash-sub">${latest.date === today ? 'Logged today' : `Last logged ${esc(dashShortDate(latest.date))}`}</span>
          </div>
          ${dashWeightChart(recent)}` : `<p class="dash-empty">No weight logged yet.</p>`}
      </section>
      <section class="dash-card d-totals">
        <div class="dash-tr">${dashIcon('run')}<span>Distance run</span><b>${totalKm.toFixed(1)} km</b></div>
        <div class="dash-tr">${dashIcon('dumbbell')}<span>Workouts completed</span><b>${totalSessions}</b></div>
        <div class="dash-tr">${dashIcon('check')}<span>Habit check-ins</span><b>${allLogs.length}</b></div>
        <div class="dash-tr">${dashIcon('flame')}<span>Longest habit streak</span><b>${longest} day${longest === 1 ? '' : 's'}</b></div>
      </section>
    </div>
  </div>`;
}

// ---- scoped import: "Import plan/program/workout (.json)" on each list page ----
// Only ever merges (never the full restore), and only accepts the matching shareType, so a full
// backup can't replace everything by accident from these buttons.
const SHARE_SECTION = { workout: 'Workouts', plan: 'Plans', program: 'Programs' };

function confirmAndMergeShare(parsed) {
  const n = k => (parsed[k] ? Object.keys(parsed[k]).length : 0);
  const pl = (c, w) => `${c} ${w}${c === 1 ? '' : 's'}`;
  const counts = [];
  if (n('programs')) counts.push(pl(n('programs'), 'program'));
  if (n('plans')) counts.push(pl(n('plans'), 'plan'));
  if (n('workouts')) counts.push(pl(n('workouts'), 'workout'));
  if (n('runTemplates')) counts.push(pl(n('runTemplates'), 'run'));
  const proceed = confirm(`Add ${counts.join(', ')} to your library? Existing exercises are reused by name. Nothing you already have is changed or removed.`);
  if (!proceed) return false;
  mergeImportPackage(parsed);
  saveAndPush();
  render();
  alert(`Added to your library: ${counts.join(', ')}.`);
  return true;
}

function importSharedFile(expectedType) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.hidden = true;
  document.body.appendChild(input);
  input.onchange = async () => {
    const file = input.files[0];
    input.remove();
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object') throw new Error('Not a valid file');
      if (!parsed.shareType) { alert(`That's a full backup, not a single ${expectedType}. Restore it from Settings.`); return; }
      if (parsed.shareType !== expectedType) {
        alert(`That's a shared ${parsed.shareType}. Import it from ${SHARE_SECTION[parsed.shareType] || 'its own page'}.`);
        return;
      }
      confirmAndMergeShare(parsed);
    } catch (e) {
      console.error(e);
      alert('Could not import that file - make sure it\'s an Compound .json file.');
    }
  };
  input.click();
}

// ---- Challenges: built-in share packages (challenges.js), started via mergeImportPackage ----
function localToday() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function isChallengeStarted(ch) {
  if (ch.pin) {
    const src = ch.pin.type === 'program' ? ch.package.programs : ch.package.plans;
    const target = src && src[ch.pin.id] && src[ch.pin.id].name;
    const pool = ch.pin.type === 'program' ? backup.programs : backup.plans;
    return !!target && Object.values(pool || {}).some(x => sameName(x.name, target));
  }
  const habits = Object.values(ch.package.habits || {});
  return habits.length > 0 && habits.every(h => Object.values(backup.habits || {}).some(x => sameName(x.name, h.name)));
}

function currentPinName() {
  if (backup.pinnedProgramId && backup.programs && backup.programs[backup.pinnedProgramId]) return backup.programs[backup.pinnedProgramId].name;
  if (backup.pinnedPlanId && backup.plans && backup.plans[backup.pinnedPlanId]) return backup.plans[backup.pinnedPlanId].name;
  return null;
}

function renderChallenges() {
  const current = currentPinName();
  return `<h2 class="section-title">Challenges</h2><div class="item-grid">` + CHALLENGES.map(ch => {
    const started = isChallengeStarted(ch);
    return Card({
      accent: ch.color,
      content: CardHeader({ title: ch.name, subtitle: `${ch.length} · ${ch.tagline}`, chip: started ? { label: 'Started', color: 'green' } : null }) + `
        <ul style="margin:12px 0 0 18px;padding:0;color:var(--text-dim);font-size:13px;line-height:1.7;">${ch.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
        ${ch.note ? `<p style="color:var(--text-faint);font-size:12px;margin-top:8px;">${esc(ch.note)}</p>` : ''}
        <p style="color:var(--text-dim);font-size:12px;margin-top:10px;">Adds ${esc(challengeContents(ch).join(', '))}</p>
        ${ch.pin ? `<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:10px;color:var(--text-dim);cursor:pointer;"><input type="checkbox" id="mc-${ch.id}" checked style="accent-color:var(--habit);" /> Set as current ${ch.pin.type}${current ? ` (replaces ${esc(current)})` : ''}</label>` : ''}
        <div style="margin-top:12px;"><button class="add-btn" style="margin-bottom:0;" data-action="challenge-start:${ch.id}">${started ? 'Start again' : 'Start challenge'}</button></div>`,
    });
  }).join('') + `</div>`;
}

function startChallengeWeb(id) {
  const ch = getChallenge(id);
  if (!ch) return;
  const box = document.getElementById(`mc-${ch.id}`);
  const makeCurrent = box ? box.checked : false;
  if (!confirm(`Start ${ch.name}? Adds ${challengeContents(ch).join(', ')}. Anything with the same name you already have is reused. Nothing is changed or removed.`)) return;
  const res = mergeImportPackage(JSON.parse(JSON.stringify(ch.package)));
  if (ch.pin && ch.pin.type === 'program') {
    const pid = res.programIds[ch.pin.id];
    if (pid && backup.programs[pid]) {
      backup.programs[pid].progress = { done: {}, skipped: [] }; // starts at week 1, item 1
      if (makeCurrent) { backup.pinnedProgramId = pid; backup.pinnedPlanId = null; }
    }
  } else if (ch.pin && ch.pin.type === 'plan' && makeCurrent) {
    const pid = res.planIds[ch.pin.id];
    if (pid) { backup.pinnedPlanId = pid; backup.pinnedProgramId = null; }
  }
  saveAndPush();
  render();
  alert(`${ch.name} started.`);
}

function renderPrograms() {
  const programs = Object.entries(backup.programs || {});
  const addBtn = `<button class="add-btn" data-action="new-program">+ New Program</button> <button class="add-btn" data-action="import-share:program">Import program (.json)</button>`;
  if (!programs.length) return `<h2 class="section-title">Programs</h2>${addBtn}<p class="empty-note">No programs yet.</p>`;
  return `<h2 class="section-title">Programs</h2>${addBtn}<div class="item-grid">` + programs.map(([id, p]) => {
    const curWeek = currentWeekIndex(p);
    const pct = p.weeks.length ? Math.round((programState(p).finishedCount / p.weeks.length) * 100) : null;
    return Card({
      accent: 'habit',
      openTarget: `program:${id}`,
      content: CardHeader({
        title: p.name,
        subtitle: `${p.weeks.length} week${p.weeks.length === 1 ? '' : 's'}${p.goal ? ` · ${p.goal}` : ''}`,
        chip: curWeek != null ? { label: `Week ${curWeek + 1}`, color: 'habit' } : null,
      }) + (pct != null ? `<div style="margin-top:10px;width:100%;">${ProgressBar(pct)}</div>` : ''),
    });
  }).join('') + `</div>`;
}

function renderPlans() {
  const plans = Object.entries(backup.plans || {});
  const addBtn = `<button class="add-btn" data-action="new-plan">+ New Plan</button> <button class="add-btn" data-action="import-share:plan">Import plan (.json)</button>`;
  if (!plans.length) return `<h2 class="section-title">Plans</h2>${addBtn}<p class="empty-note">No plans yet.</p>`;
  return `<h2 class="section-title">Plans</h2>${addBtn}<div class="item-grid">` + plans.map(([id, p]) => {
    const items = (p.itemOrder || []).map(it => it.type === 'workout' ? backup.workouts[it.id] : backup.runTemplates[it.id]).filter(Boolean);
    const strip = items.length
      ? `<div style="display:flex;gap:2px;margin-top:10px;height:5px;border-radius:3px;overflow:hidden;">${items.map(i => `<div style="flex:1;background:var(--${i.color || 'green'});"></div>`).join('')}</div>`
      : '';
    return Card({
      accent: 'green',
      openTarget: `plan:${id}`,
      content: CardHeader({ title: p.name, subtitle: items.map(i => i.name).join(', ') || 'Empty plan' }) + strip,
    });
  }).join('') + `</div>`;
}

function renderWorkouts() {
  const workouts = Object.entries(backup.workouts || {});
  const addBtn = `<button class="add-btn" data-action="new-workout">+ New Workout</button> <button class="add-btn" data-action="import-share:workout">Import workout (.json)</button>`;
  if (!workouts.length) return `<h2 class="section-title">Workouts</h2>${addBtn}<p class="empty-note">No workouts yet.</p>`;
  return `<h2 class="section-title">Workouts</h2>${addBtn}<div class="item-grid">` + workouts.map(([id, w]) => Card({
    accent: w.color,
    openTarget: `workout:${id}`,
    content: CardHeader({
      title: w.name,
      subtitle: `${w.exerciseIds.length} exercise${w.exerciseIds.length === 1 ? '' : 's'}`,
      chip: { label: w.color, color: w.color },
    }) + `<div style="margin-top:10px;width:100%;"><button class="add-btn" style="margin-bottom:0;" data-action="workout-start:${id}">Start</button></div>`,
  })).join('') + `</div>`;
}

function renderExercises() {
  const exercises = Object.values(backup.exercises || {}).sort((a, b) => a.name.localeCompare(b.name));
  if (!exercises.length) return `<h2 class="section-title">Exercises</h2><p class="empty-note">No exercises yet.</p>`;
  return `<h2 class="section-title">Exercises</h2><div class="item-grid">` + exercises.map(x => Card({
    accent: 'plum',
    content: CardHeader({ title: x.name }) + `<div style="margin-top:10px;">${delBtn('Delete', `data-action="delete-exercise:${x.id}"`)}</div>`,
  })).join('') + `</div>`;
}

function renderRuns() { return renderRunsList() + runTemplatesSection(); }

function renderRunsList() {
  const runs = Object.values(backup.runs || {}).sort((a, b) => b.date.localeCompare(a.date));
  const addBtn = `<button class="add-btn" data-action="add-run">+ Log Run</button>`;
  if (!runs.length) return `<h2 class="section-title">Runs</h2>${addBtn}<p class="empty-note">No runs logged yet.</p>`;
  return `<h2 class="section-title">Runs</h2>${addBtn}<div class="item-grid">` + runs.map(r => Card({
    accent: 'green',
    actionTarget: `edit-run:${r.id}`,
    content: CardHeader({
      title: `${r.distance} km${r.pace ? ` · ${r.pace}/km` : ''}`,
      subtitle: `${r.date}${r.structure ? ` · ${r.structure}` : ''}`,
      chip: { label: 'run', color: 'green' },
    }),
  })).join('') + `</div>`;
}

function openRunFormModal(existingId) {
  const r = existingId ? backup.runs[existingId] : null;
  const today = new Date().toISOString().slice(0, 10);
  openDetailModal(`
    <h2>${existingId ? 'Edit Run' : 'Log Run'}</h2>
    <div class="field"><label>Date</label><input type="date" id="runDate" value="${r ? r.date : today}" /></div>
    <div class="field"><label>Distance (km)</label><input type="number" step="0.1" id="runDistance" placeholder="e.g. 5" value="${r ? r.distance : ''}" /></div>
    <div class="field"><label>Pace (min/km, optional)</label><input type="text" id="runPace" placeholder="e.g. 5:30" value="${r && r.pace ? r.pace : ''}" /></div>
    <div class="field"><label>Structure (optional)</label><input type="text" id="runStructure" placeholder="e.g. 6x400m @ 1:45" value="${r && r.structure ? r.structure : ''}" /></div>
    <div class="modal-actions">
      ${existingId ? delBtn('Delete', 'id="runDelBtn" style="margin-right:auto;"') : ''}
      <button class="btn secondary" id="runCancelBtn">Cancel</button>
      <button class="btn primary" id="runSaveBtn">Save</button>
    </div>
  `);
  document.getElementById('runCancelBtn').onclick = closeDetailModal;
  document.getElementById('runSaveBtn').onclick = () => {
    const distance = document.getElementById('runDistance').value;
    if (!distance) return;
    const date = document.getElementById('runDate').value || today;
    const pace = document.getElementById('runPace').value.trim();
    const structure = document.getElementById('runStructure').value.trim();
    const id = existingId || newId();
    if (!backup.runs) backup.runs = {};
    // keep fields this form doesn't show (runTemplateId, notes) - dropping runTemplateId would
    // un-link the run from its plan item and from program progress
    backup.runs[id] = { ...(r || {}), id, date, distance: Number(distance), pace: pace || null, structure: structure || null };
    if (!existingId) { recordProgramLog(id); wAutoTickWorkoutHabits(date); }
    saveAndPush();
    closeDetailModal();
    render();
  };
  if (existingId) {
    document.getElementById('runDelBtn').onclick = async () => {
      const ok = await confirmDelete(`Delete this run (${r.distance} km on ${r.date})? This can't be undone.`);
      if (!ok) return;
      delete backup.runs[existingId];
      saveAndPush();
      closeDetailModal();
      render();
    };
  }
}

function renderWeight() {
  const entries = Object.values(backup.weightEntries || {}).sort((a, b) => b.date.localeCompare(a.date));
  const addBtn = `<button class="add-btn" data-action="add-weight">+ Log weight</button>`;
  if (!entries.length) return `<h2 class="section-title">Weight</h2>${addBtn}<p class="empty-note">No weight logged yet.</p>`;
  const chron = entries.slice().reverse();
  return `<h2 class="section-title">Weight</h2>${addBtn}<div class="item-grid">` + entries.map(w => {
    const idx = chron.findIndex(e => e.id === w.id);
    const prev = idx > 0 ? chron[idx - 1] : null;
    const delta = prev ? +(w.weightKg - prev.weightKg).toFixed(1) : null;
    const deltaLabel = delta == null ? '' : delta === 0 ? '±0 kg' : (delta > 0 ? `+${delta} kg` : `${delta} kg`);
    return Card({
      accent: 'wk2',
      actionTarget: `edit-weight:${w.id}`,
      content: CardHeader({ title: `${w.weightKg} kg`, subtitle: `${w.date}${deltaLabel ? ` · ${deltaLabel} vs previous` : ''}` }),
    });
  }).join('') + `</div>`;
}

// ---- Journal: same data as the phone (journalEntries + journalNotes), [Bracket] links ----
// A writing page, not a dialog: entry list on the left, the entry itself as a full-height page on
// the right (date as the title, borderless editor that grows with the text), autosaved while typing.
var journalView = null;  // null = entry page, 'notes' = linked notes list, { note: id } = one note
var journalSel = null;   // id of the entry shown on the page; null = a new, not yet saved page
var journalDraftDate = null;
var journalSaveTimer = null;

function journalTitles(text) {
  const out = [], seen = new Set(), re = /\[([^\[\]]+)\]/g;
  let m;
  while ((m = re.exec(text || ''))) { const t = m[1].trim(); if (t && !seen.has(t)) { seen.add(t); out.push(t); } }
  return out;
}

/** Entry text as HTML, with [Bracketed] phrases turned into links to their note. Works on the raw
 *  text and escapes each piece, so titles containing & or < still match their note. */
function journalTextHtml(text) {
  const notes = new Map(Object.values(backup.journalNotes || {}).map(n => [n.title, n]));
  const re = /\[([^\[\]]+)\]/g;
  let out = '', last = 0, m;
  while ((m = re.exec(text))) {
    out += esc(text.slice(last, m.index));
    const n = notes.get(m[1].trim());
    out += n ? `<span data-action="open-note:${n.id}" class="journal-link">[${esc(m[1])}]</span>` : esc(m[0]);
    last = re.lastIndex;
  }
  return out + esc(text.slice(last));
}

function journalBacklinks(title) {
  return Object.values(backup.journalEntries || {}).filter(e => journalTitles(e.text).includes(title)).sort((a, b) => b.date.localeCompare(a.date));
}

function journalLongDate(ds) {
  return new Date(ds + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function journalSortedEntries() {
  return Object.values(backup.journalEntries || {}).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

function journalListHtml() {
  const entries = journalSortedEntries();
  const onEntry = !journalView;
  const trashN = Object.keys(backup.journalTrash || {}).length;
  const noteCount = Object.keys(backup.journalNotes || {}).length;
  let html = wSearch('Search journal') + `<div class="w-li new" data-action="new-journal"><b class="w-acc">+ New entry</b></div>`;
  if (onEntry && !journalSel) html += `<div class="w-li on"><div class="w-t"><b>${esc(journalLongDate(journalDraftDate || localToday()))}</b><small>New page</small></div></div>`;
  let cur = null;
  entries.forEach(e => {
    const mo = new Date(e.date + 'T00:00:00').toLocaleString('en', { month: 'long', year: 'numeric' });
    if (mo !== cur) { html += `<div class="w-lh">${mo}</div>`; cur = mo; }
    const d = new Date(e.date + 'T00:00:00');
    const preview = e.text.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Empty';
    html += `<div class="w-li ${onEntry && journalSel === e.id ? 'on' : ''}" data-action="edit-journal:${e.id}" data-q="${esc(e.text.toLowerCase())}"><div class="w-t"><b>${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</b><small>${esc(preview)}</small></div></div>`;
  });
  if (!entries.length) html += '<p class="w-dim" style="padding:10px">No entries yet.</p>';
  html += `<div class="w-list-foot">
    <div class="w-li ${journalView === 'notes' || (journalView && journalView.note) ? 'on' : ''}" data-action="journal-notes">${W_SVG('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>')}<div class="w-t"><b>Linked notes</b></div><span class="w-r">${noteCount || ''}</span></div>
    <div class="w-li ${journalView === 'trash' ? 'on' : ''}" data-action="journal-trash">${W_TRASH_IC}<div class="w-t"><b>Recently Deleted</b><small>Kept for ${W_TRASH_DAYS} days</small></div><span class="w-r">${trashN || ''}</span></div></div>`;
  return html;
}

function journalLinksHtml(text) {
  const notes = new Map(Object.values(backup.journalNotes || {}).map(n => [n.title, n]));
  const links = journalTitles(text).map(t => notes.get(t)).filter(Boolean);
  if (!links.length) return '<span class="journal-hint">Put a phrase in [brackets] to link it to a note.</span>';
  return 'Links: ' + links.map(n => `<span class="chip c-habit journal-chip" data-action="open-note:${n.id}">${esc(n.title)}</span>`).join(' ');
}

function renderJournal() {
  if (wPurgeJournalTrash()) saveAndPush();
  // Opening the section lands on today's page: the existing entry, or a fresh page to write on.
  if (!journalView && journalSel && !(backup.journalEntries || {})[journalSel]) journalSel = null;
  if (!journalView && !journalSel && !journalDraftDate) {
    const today = Object.values(backup.journalEntries || {}).find(x => x.date === localToday());
    if (today) journalSel = today.id;
  }
  let main, insp = '';
  if (journalView === 'trash') main = wJournalTrashPage();
  else if (journalView && journalView.note) main = renderJournalNote(journalView.note);
  else if (journalView === 'notes') main = renderJournalNotesList();
  else {
    main = renderJournalEntryPage();
    const e = journalSel ? backup.journalEntries[journalSel] : null;
    const ds = e ? e.date : (journalDraftDate || localToday());
    const habits = wHabits();
    const logs = Object.values(backup.habitLogs || {}).filter(l => l.date === ds && wHabitVisible(backup.habits[l.habitId]));
    const sessions = Object.values(backup.sessions || {}).filter(s => s.date === ds);
    const runs = Object.values(backup.runs || {}).filter(r => r.date === ds);
    insp = `<div class="w-card"><div class="w-lbl">This entry</div><div class="w-row"><span class="w-grow">Words</span><span class="w-dim" id="jeWords">${e ? e.text.split(/\s+/).filter(Boolean).length : 0}</span></div></div>
      <div class="w-card"><div class="w-lbl">That day</div>
        ${habits.length ? `<div class="w-row">${wRing(Math.round(100 * logs.length / habits.length), dashWeekColor(ds), 22, 3.5)}<span class="w-grow">${logs.length} of ${habits.length} habits</span></div>` : ''}
        ${sessions.map(s => `<div class="w-row"><span class="w-dot" style="background:${wColor(s.color)}"></span><span class="w-grow">${esc(s.workoutName)}</span></div>`).join('')}
        ${runs.map(r => `<div class="w-row"><span class="w-dot" style="background:var(--green)"></span><span class="w-grow">${esc(String(r.distance))} km run</span></div>`).join('')}
        ${!sessions.length && !runs.length ? '<div class="w-row w-dim">No training</div>' : ''}</div>
      <div class="w-card"><div class="w-lbl">Deleting</div><div class="w-dim">Clicking an entry only opens it. To delete one, use the ⋯ menu next to the date. It goes to Recently Deleted for ${W_TRASH_DAYS} days, so you can restore it.</div></div>`;
  }
  return wLayout({ title: 'Journal', toolbar: '<button class="w-btn p" data-action="new-journal">+ New Entry</button>', list: `<div class="journal-side w-jside">${journalListHtml()}</div>`, pane: main, insp, paneClass: 'w-pane-journal' });
}

function renderJournalEntryPage() {
  const e = journalSel ? backup.journalEntries[journalSel] : null;
  const date = e ? e.date : (journalDraftDate || localToday());
  const text = e ? e.text : '';
  return `
    <div class="journal-page">
      <div class="journal-page-head">
        <h1 class="journal-title">${esc(journalLongDate(date))}</h1>
        <div class="journal-meta">
          <input type="date" id="jeDate" value="${date}" aria-label="Entry date" />
          <span id="jeStatus" class="journal-status">${e ? 'Saved' : 'Not saved yet'}</span>
          ${e ? W_JOURNAL_MENU : ''}
        </div>
        <div id="jeLinks" class="journal-links">${journalLinksHtml(text)}</div>
      </div>
      <textarea id="jeText" class="journal-editor" placeholder="Write about your day...">${esc(text)}</textarea>
    </div>`;
}

function renderJournalNotesList() {
  const notes = Object.values(backup.journalNotes || {}).sort((a, b) => a.title.localeCompare(b.title));
  return `
    <div class="journal-page">
      <h1 class="journal-title">Linked notes</h1>
      <p class="journal-hint" style="margin:-8px 0 24px;">A note is created for every [phrase in brackets] in your entries.</p>
      ${notes.length ? `<div class="item-grid">` + notes.map(n => {
        const c = journalBacklinks(n.title).length;
        return Card({ accent: 'wk4', actionTarget: `open-note:${n.id}`, content: CardHeader({ title: n.title, subtitle: `${c} entr${c === 1 ? 'y mentions' : 'ies mention'} this` }) });
      }).join('') + `</div>` : '<p class="empty-note">No linked notes yet.</p>'}
    </div>`;
}

function renderJournalNote(id) {
  const n = (backup.journalNotes || {})[id];
  if (!n) { journalView = 'notes'; return renderJournalNotesList(); }
  const links = journalBacklinks(n.title);
  return `
    <div class="journal-page">
      <div class="journal-page-head">
        <h1 class="journal-title">${esc(n.title)}</h1>
        <div class="journal-meta">
          <span class="journal-hint">Linked note · mentioned in ${links.length} entr${links.length === 1 ? 'y' : 'ies'}</span>
          <span id="noteStatus" class="journal-status">Saved</span>
          ${delBtn('Delete', `data-action="note-delete:${id}" style="margin-left:auto;"`)}
        </div>
      </div>
      <textarea id="noteText" class="journal-editor journal-editor-short" data-note-id="${id}" placeholder="Your own notes about ${esc(n.title)} (optional)...">${esc(n.text || '')}</textarea>
      <div class="modal-sub-title" style="margin-top:28px;">Mentioned in</div>
      ${links.length ? links.map(e => `
        <div class="journal-backlink" data-action="edit-journal:${e.id}">
          <div class="journal-list-date">${esc(journalLongDate(e.date))}</div>
          <div class="journal-backlink-text">${journalTextHtml(e.text)}</div>
        </div>`).join('') : '<p class="empty-note">Nothing currently mentions this note.</p>'}
    </div>`;
}

/** Same rule as the phone's saveJournalEntry(): every [Bracketed] phrase gets a note if it has none yet. */
function saveJournalEntryWeb(entry) {
  if (!backup.journalEntries) backup.journalEntries = {};
  if (!backup.journalNotes) backup.journalNotes = {};
  const id = entry.id || newId();
  backup.journalEntries[id] = { id, date: entry.date, text: entry.text };
  journalTitles(entry.text).forEach(title => {
    if (!Object.values(backup.journalNotes).some(n => n.title === title)) {
      const noteId = newId();
      backup.journalNotes[noteId] = { id: noteId, title, text: '', createdAt: entry.date };
    }
  });
  return id;
}

function autoGrow(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }

/** Writes the page to the backup and updates the list, title and link chips in place - no full
 *  re-render, so the cursor and scroll position stay exactly where they are while typing. */
function flushJournalEntry(redraw = true) {
  clearTimeout(journalSaveTimer); journalSaveTimer = null;
  const ta = document.getElementById('jeText');
  const dateInput = document.getElementById('jeDate');
  if (!ta || !dateInput) return;
  const text = ta.value;
  const date = dateInput.value || localToday();
  const existing = journalSel ? backup.journalEntries[journalSel] : null;
  if (!existing && !text.trim()) return; // nothing written yet - don't create an empty entry
  if (existing && existing.text === text && existing.date === date) { const s = document.getElementById('jeStatus'); if (s) s.textContent = 'Saved'; return; }
  const hadDelete = !!existing;
  journalSel = saveJournalEntryWeb({ id: journalSel, date, text });
  journalDraftDate = null;
  saveAndPush();
  const s0 = document.getElementById('jeStatus'); if (s0) s0.textContent = 'Saved';
  // On blur only the data is saved: redrawing here would replace the very link or list item the
  // mouse is about to click, and the click would be lost. The next render redraws everything.
  if (!redraw) return;
  const side = document.querySelector('.journal-side'); if (side) side.innerHTML = journalListHtml();
  const links = document.getElementById('jeLinks'); if (links) links.innerHTML = journalLinksHtml(text);
  const title = document.querySelector('.journal-title'); if (title) title.textContent = journalLongDate(date);
  const s = document.getElementById('jeStatus'); if (s) s.textContent = 'Saved';
  if (!hadDelete) { const meta = document.querySelector('.journal-meta'); if (meta) meta.insertAdjacentHTML('beforeend', W_JOURNAL_MENU); }
  const wc = document.getElementById('jeWords'); if (wc) wc.textContent = text.split(/\s+/).filter(Boolean).length;
}

function flushJournalNote(redraw = true) {
  clearTimeout(journalSaveTimer); journalSaveTimer = null;
  const ta = document.getElementById('noteText');
  if (!ta) return;
  const n = (backup.journalNotes || {})[ta.dataset.noteId];
  if (!n || n.text === ta.value) { const s = document.getElementById('noteStatus'); if (s) s.textContent = 'Saved'; return; }
  n.text = ta.value;
  saveAndPush();
  const s = document.getElementById('noteStatus'); if (s) s.textContent = 'Saved';
}

function wireJournal() {
  const entryTa = document.getElementById('jeText');
  const noteTa = document.getElementById('noteText');
  const ta = entryTa || noteTa;
  if (!ta) return;
  const flush = entryTa ? flushJournalEntry : flushJournalNote;
  const status = document.getElementById(entryTa ? 'jeStatus' : 'noteStatus');
  autoGrow(ta);
  ta.addEventListener('input', () => {
    autoGrow(ta);
    if (status) status.textContent = 'Saving...';
    clearTimeout(journalSaveTimer);
    journalSaveTimer = setTimeout(flush, 800);
  });
  ta.addEventListener('blur', () => flush(false)); // clicking anything else saves first (data only, see flushJournalEntry)
  ta.addEventListener('keydown', (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 's') { ev.preventDefault(); flush(); } });
  const dateInput = document.getElementById('jeDate');
  if (dateInput) dateInput.addEventListener('change', () => {
    if (!journalSel) journalDraftDate = dateInput.value;
    const title = document.querySelector('.journal-title'); if (title) title.textContent = journalLongDate(dateInput.value || localToday());
    flush();
  });
  if (entryTa && !entryTa.value) entryTa.focus(); // a fresh page is ready to type on
}
window.addEventListener('beforeunload', () => { if (journalSaveTimer) { flushJournalEntry(); flushJournalNote(); } });

function deleteJournalEntryWeb() {
  if (journalSel) wTrashJournalEntry(journalSel);
}
const W_JOURNAL_MENU = `<details class="w-menu"><summary class="w-btn" title="More">⋯</summary><div class="w-menu-pop"><div class="danger" data-action="journal-move-trash">Move to Recently Deleted</div></div></details>`;

async function deleteJournalNoteWeb(id) {
  const n = (backup.journalNotes || {})[id];
  if (!n) return;
  const ok = await confirmDelete(`Delete the note "${n.title}"? Entries that mention it keep their text. If you save one of those entries again, the note is created again.`);
  if (!ok) return;
  delete backup.journalNotes[id];
  journalView = 'notes';
  saveAndPush();
  render();
}

// ---- Deletes that only existed on the phone ----
async function deleteExerciseWeb(id) {
  const x = (backup.exercises || {})[id];
  if (!x) return;
  const uses = Object.values(backup.workouts || {}).filter(w => (w.exerciseIds || []).includes(id)).length;
  const ok = await confirmDelete(uses ? `Delete "${x.name}"? It will be removed from ${uses} workout${uses === 1 ? '' : 's'}. Logged sessions stay.` : `Delete "${x.name}"?`);
  if (!ok) return;
  delete backup.exercises[id];
  Object.values(backup.workouts || {}).forEach(w => {
    w.exerciseIds = (w.exerciseIds || []).filter(e => e !== id);
    if (w.targets) delete w.targets[id];
  });
  saveAndPush();
  render();
}

function runTemplatesSection() {
  const tpls = Object.values(backup.runTemplates || {}).sort((a, b) => a.name.localeCompare(b.name));
  if (!tpls.length) return '';
  return `<div class="modal-sub-title" style="margin:28px 0 10px;">Run templates</div><div class="item-grid">` + tpls.map(r => Card({
    accent: r.color || 'green',
    content: CardHeader({ title: r.name, subtitle: r.goal || 'Run' }) + `<div style="margin-top:10px;">${delBtn('Delete', `data-action="delete-runtpl:${r.id}"`)}</div>`,
  })).join('') + `</div>`;
}

async function deleteRunTemplateWeb(id) {
  const r = (backup.runTemplates || {})[id];
  if (!r) return;
  const inPlans = Object.values(backup.plans || {}).filter(p => (p.runTemplateIds || []).includes(id) || (p.itemOrder || []).some(it => it.type === 'run' && it.id === id)).length;
  const ok = await confirmDelete(`Delete the run template "${r.name}"?${inPlans ? ` It will be removed from ${inPlans} plan${inPlans === 1 ? '' : 's'}.` : ''} Logged runs stay.`);
  if (!ok) return;
  delete backup.runTemplates[id];
  Object.values(backup.plans || {}).forEach(p => {
    p.runTemplateIds = (p.runTemplateIds || []).filter(x => x !== id);
    if (p.itemOrder) p.itemOrder = p.itemOrder.filter(it => !(it.type === 'run' && it.id === id));
  });
  saveAndPush();
  render();
}

// ---- Habits page: month navigation + all-time stats ----
let habitsYear = null;   // null = current month
let habitsMonth = null;

function dayDiff(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }

/** Consistency for one habit within the viewed month, interval-aware (a 5-day habit done on
 *  schedule scores 100%). Only counts from the habit's first-ever log, and never past today. */
function habitMonthScore(habit, sortedDates, monthStart, monthEnd) {
  if (!sortedDates.length) return 0;
  const from = sortedDates[0] > monthStart ? sortedDates[0] : monthStart;
  if (from > monthEnd) return 0;
  const days = dayDiff(from, monthEnd) + 1;
  const logs = sortedDates.filter(d => d >= from && d <= monthEnd).length;
  const expected = Math.max(1, Math.round(expectedOccurrences(habit, from, monthEnd)));
  return Math.min(100, Math.round((logs / expected) * 100));
}

/** All-time numbers for one habit. A streak is a run of logs where each gap is within the habit's
 *  interval (1 day for daily habits, N days for an every-N-days habit), so an interval habit done
 *  on schedule keeps its streak. The current streak stays alive until the next due day has passed,
 *  so a daily habit not ticked *yet* today still shows yesterday's streak. */
function habitAllTime(habit, sortedDates, today) {
  const dates = [...new Set(sortedDates)].filter(d => d <= today);
  if (!dates.length) return null;
  const interval = habit.weeklyTarget ? 8 - habit.weeklyTarget : (habit.intervalDays && habit.intervalDays > 1 ? habit.intervalDays : 1);
  let run = 1, longest = 1;
  for (let i = 1; i < dates.length; i++) {
    const allowedGap = habit.weeklyTarget ? 8 - habit.weeklyTarget : intervalOn(habit, dates[i - 1]); // 5x/week: up to 2 rest days in a row
    run = dayDiff(dates[i - 1], dates[i]) <= allowedGap ? run + 1 : 1;
    if (run > longest) longest = run;
  }
  const current = dayDiff(dates[dates.length - 1], today) <= interval ? run : 0;
  return { since: dates[0], daysSince: dayDiff(dates[0], today) + 1, total: dates.length, current, longest, interval };
}

function fmtDate(ds) {
  return new Date(ds + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function habitAllTimeTable(habits, logDatesByHabit, today) {
  const unit = (n, interval) => interval > 1 ? `${n}x on time` : `${n} day${n === 1 ? '' : 's'}`;
  const head = ['Habit', 'Since', 'Total', 'Current streak', 'Longest streak']
    .map((t, i) => `<div style="${i ? 'width:130px;' : 'width:160px;'}flex-shrink:0;font-size:11px;color:var(--text-faint);text-transform:uppercase;letter-spacing:.04em;">${t}</div>`).join('');
  const rows = habits.map(([id, h]) => {
    const s = habitAllTime(h, logDatesByHabit.get(id), today);
    const cell = (v, w = 130, strong = false) => `<div style="width:${w}px;flex-shrink:0;font-size:13px;color:var(${strong ? '--text' : '--text-dim'});">${v}</div>`;
    if (!s) return `<div style="display:flex;padding:8px 0;border-top:1px solid var(--border);">${cell(`<span data-action="open-habit:${id}" style="cursor:pointer;">${esc(h.name)}</span>`, 160, true)}${cell('Not started yet', 520)}</div>`;
    const best = s.current > 0 && s.current === s.longest;
    return `<div style="display:flex;padding:8px 0;border-top:1px solid var(--border);">
      ${cell(`<span data-action="open-habit:${id}" style="cursor:pointer;">${esc(h.name)}</span>`, 160, true)}
      ${cell(`${fmtDate(s.since)}<div style="font-size:11px;color:var(--text-faint);">${s.daysSince} day${s.daysSince === 1 ? '' : 's'} ago</div>`)}
      ${cell(`${s.total}x`)}
      ${cell(s.current ? `<span style="color:var(--habit);font-weight:600;">${unit(s.current, s.interval)}</span>${best ? ' <span style="font-size:11px;color:var(--text-faint);">best</span>' : ''}` : '<span style="color:var(--text-faint);">0</span>')}
      ${cell(unit(s.longest, s.interval))}
    </div>`;
  }).join('');
  return `<div class="modal-sub-title" style="margin:28px 0 10px;">All time</div>
    <div style="overflow-x:auto;"><div style="min-width:680px;"><div style="display:flex;padding-bottom:6px;">${head}</div>${rows}</div></div>`;
}

function renderHabits() {
  const habits = Object.entries(backup.habits || {}).filter(([, h]) => wHabitVisible(h)).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const addBtn = `<button class="add-btn" data-action="new-habit">+ New Habit</button>`;
  if (!habits.length) return `<h2 class="section-title">Habits</h2>${addBtn}<p class="empty-note">No habits yet.</p>`;

  const now = new Date();
  // Local date, not toISOString() (UTC) - in Germany that showed yesterday until 02:00.
  const todayStr = localToday();
  if (habitsYear == null) { habitsYear = now.getFullYear(); habitsMonth = now.getMonth(); }
  const y = habitsYear, m = habitsMonth;
  const isCurrentMonth = y === now.getFullYear() && m === now.getMonth();
  const monthLabel = new Date(y, m, 1).toLocaleString('en', { month: 'long', year: isCurrentMonth ? undefined : 'numeric' });
  const daysInMonth = new Date(y, m + 1, 0).getDate(); // used for the grid itself - show the whole month, not just days elapsed
  const visibleDays = isCurrentMonth ? now.getDate() : daysInMonth; // only days elapsed so far count toward "how consistent have you been"
  const monthStart = `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const dateOf = (d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const WEEK_COLORS = ['wk1', 'wk2', 'wk3', 'wk4', 'wk5'];
  const firstDow = (new Date(y, m, 1).getDay() + 6) % 7; // 0 = Monday
  const weekIndexOf = (d) => Math.floor((d - 1 + firstDow) / 7);

  const logDatesByHabit = new Map(habits.map(([id]) => [id, Object.values(backup.habitLogs || {}).filter(l => l.habitId === id).map(l => l.date).sort()]));

  let totalLogs = 0;
  const dailyPct = [];
  for (let d = 1; d <= visibleDays; d++) {
    const ds = dateOf(d);
    const dueHabits = habits.filter(([id, h]) => isHabitDueOn(h, ds, logDatesByHabit.get(id)));
    const done = dueHabits.filter(([id]) => logDatesByHabit.get(id).includes(ds)).length;
    totalLogs += done;
    dailyPct.push({ x: String(d), y: dueHabits.length ? Math.round((done / dueHabits.length) * 100) : 100 });
  }
  const overallPct = dailyPct.length ? Math.round(dailyPct.reduce((a, p) => a + p.y, 0) / dailyPct.length) : 0;

  // Week color bands header, spanning the whole month (including future weeks) so Week 5 never
  // looks cut off just because the month hasn't reached it yet - matching the columns below.
  let bands = `<div style="width:150px;flex-shrink:0;"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const wk = weekIndexOf(d);
    const isFirstOfWeek = d === 1 || weekIndexOf(d - 1) !== wk;
    if (isFirstOfWeek) {
      let span = 1;
      while (d + span <= daysInMonth && weekIndexOf(d + span) === wk) span++;
      bands += `<div style="width:${span * 30 + (span - 1) * 4}px;flex-shrink:0;background:var(--${WEEK_COLORS[wk % 5]});height:22px;display:flex;align-items:center;justify-content:center;font-size:11px;letter-spacing:.08em;color:#141414;font-weight:600;margin-right:4px;">WEEK ${wk + 1}</div>`;
    }
  }
  // A small "Today" label positioned above its exact column, so it's unambiguous which checkbox
  // is today's without having to go find the Dashboard - future days simply get no label at all,
  // same as any other day that isn't today.
  let todayLabelRow = `<div style="width:150px;flex-shrink:0;"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const isToday = isCurrentMonth && d === visibleDays;
    todayLabelRow += `<div style="width:30px;flex-shrink:0;margin-right:4px;text-align:center;">${isToday ? `<span style="font-size:9px;letter-spacing:.06em;color:var(--habit);font-weight:600;">TODAY</span>` : ''}</div>`;
  }

  let gridRows = '';
  const habitTotals = [];
  habits.forEach(([id, h], habitIndex) => {
    let count = 0;
    const sortedDates = Object.values(backup.habitLogs || {}).filter(l => l.habitId === id).map(l => l.date).sort();
    const isIntervalHabit = h.intervalDays && h.intervalDays > 1;
    const dueToday = isIntervalHabit && isHabitDueOn(h, todayStr, sortedDates) && !sortedDates.includes(todayStr);
    let row = `<div style="width:150px;flex-shrink:0;font-size:14px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:8px;display:flex;align-items:center;gap:5px;">
      <span data-action="open-habit:${id}" style="cursor:pointer;overflow:hidden;text-overflow:ellipsis;" title="Edit or delete">${esc(h.name)}</span>
      ${dueToday ? `<span class="chip c-habit" style="font-size:9px;padding:1px 6px;">due</span>` : ''}
    </div>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = dateOf(d);
      const wk = weekIndexOf(d);
      const done = Object.values(backup.habitLogs || {}).some(l => l.habitId === id && l.date === ds);
      const isToday = ds === todayStr;
      const isFuture = ds > todayStr;
      // Not every day is a day this habit is due - an interval habit shows an X on a day it's
      // correctly not due, instead of looking exactly like a day that was simply missed.
      const dueThatDay = done || isHabitDueOn(h, ds, sortedDates);
      if (done) count++;
      row += `<div style="width:30px;flex-shrink:0;display:flex;justify-content:center;margin-right:4px;${isToday ? 'background:var(--surface-2);padding:4px 0;' : ''}${isFuture ? 'opacity:0.35;' : dueThatDay ? '' : 'opacity:0.4;'}">
        <div data-action="${isFuture ? '' : `toggle-habit-date:${id}|${ds}`}" style="cursor:${isFuture ? 'default' : 'pointer'};">
          ${done
            ? `<svg width="18" height="18" viewBox="0 0 18 18"><rect width="18" height="18" rx="3" fill="var(--${WEEK_COLORS[wk % 5]})"/><path d="M4.5 9l2.5 2.5L13.5 5.5" stroke="var(--surface-1)" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`
            : !dueThatDay
              ? `<svg width="18" height="18" viewBox="0 0 18 18"><rect x="1" y="1" width="16" height="16" rx="3" fill="none" stroke="var(--border)" stroke-width="1.3"/><path d="M6 6l6 6M12 6l-6 6" stroke="var(--text-faint)" stroke-width="1.3" stroke-linecap="round"/></svg>`
              : `<svg width="18" height="18" viewBox="0 0 18 18"><rect x="1" y="1" width="16" height="16" rx="3" fill="none" stroke="${isToday ? 'var(--habit)' : 'var(--border)'}" stroke-width="${isToday ? '1.8' : '1.3'}"/></svg>`}
        </div>
      </div>`;
    }
    const habitScore = habitMonthScore(h, sortedDates, monthStart, dateOf(visibleDays));
    habitTotals.push(habitScore);
    // The consistency bar sits immediately after this same habit's own checkboxes, in the same
    // row, at the same 18px height - so the correlation between the boxes and the percentage is
    // immediate, instead of a separate "Analysis" column disconnected from the row it describes.
    row += `<div style="width:200px;flex-shrink:0;margin-left:16px;display:flex;align-items:center;gap:6px;">
      <div class="progress-track" style="flex:1;height:10px;"><div class="progress-fill" style="width:${habitScore}%;height:100%;background:${habitScore >= 90 ? 'var(--score-top)' : habitScore >= 75 ? 'var(--score-good)' : habitScore >= 50 ? 'var(--score-mid)' : 'var(--score-low)'};"></div></div>
      <span style="font-size:12px;font-family:var(--font-mono);color:var(--text-dim);width:40px;flex-shrink:0;text-align:right;">${habitScore}%</span>
    </div>`;
    gridRows += `<div style="display:flex;align-items:center;padding:12px 0;border-bottom:1px solid var(--border);">${row}</div>`;
  });

  const gridWidth = 150 + daysInMonth * 34 + 16 + 200; // label + day cells + gap + inline consistency bar

  return `
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
      <h2 class="section-title" style="margin:0;">Habits - ${monthLabel}</h2>
      <button class="add-btn" style="margin:0;padding:4px 12px;" data-action="hab-prev" aria-label="Previous month">‹</button>
      ${isCurrentMonth ? '' : `<button class="add-btn" style="margin:0;padding:4px 12px;" data-action="hab-next" aria-label="Next month">›</button>
      <button class="add-btn" style="margin:0;padding:4px 12px;" data-action="hab-today">This month</button>`}
    </div>
    <div style="display:flex;gap:24px;align-items:center;margin-bottom:20px;">
      <div><div class="item-sub">Habits</div><div class="item-name" style="font-size:20px;">${habits.length}</div></div>
      <div><div class="item-sub">Logged in ${isCurrentMonth ? 'this month' : monthLabel}</div><div class="item-name" style="font-size:20px;">${totalLogs}</div></div>
      <div style="flex:1;max-width:220px;">
        <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-faint);margin-bottom:4px;"><span>Progress</span><span>${overallPct}%</span></div>
        <div class="progress-track"><div class="progress-fill" style="width:${overallPct}%;"></div></div>
      </div>
    </div>
    ${addBtn}
    <div style="overflow-x:auto;">
      <div style="display:flex;margin-bottom:4px;">${bands}</div>
      <div style="display:flex;">${todayLabelRow}</div>
      ${gridRows}
      <div style="margin-top:16px;width:${gridWidth}px;">${lineChartSvg(dailyPct, { width: gridWidth, color: 'var(--habit)', unit: '%', fixedRange: [0, 100], caption: `Overall daily completion - ${monthLabel}` })}</div>
    </div>
    ${habitAllTimeTable(habits, logDatesByHabit, todayStr)}
    <div style="margin-top:28px;width:${gridWidth}px;">${habitConsistencyChart(gridWidth)}</div>
  `;
}

function renderFood() {
  const notes = Object.values(backup.foodNotes || {}).sort((a, b) => b.date.localeCompare(a.date));
  const addBtn = `<button class="add-btn" data-action="add-food">+ Add note</button>`;
  if (!notes.length) return `<h2 class="section-title">Food</h2>${addBtn}<p class="empty-note">No food notes yet.</p>`;
  return `<h2 class="section-title">Food</h2>${addBtn}<div class="item-grid-wide">` + notes.map(n => {
    const macros = [];
    if (n.calories != null) macros.push(`${n.calories} kcal`);
    if (n.protein != null) macros.push(`${n.protein}g protein`);
    if (n.carbs != null) macros.push(`${n.carbs}g carbs`);
    if (n.fat != null) macros.push(`${n.fat}g fat`);
    return Card({
      accent: 'wk3',
      actionTarget: `edit-food:${n.id}`,
      content: `
        <div class="item-sub">${esc(n.date)}</div>
        <div class="item-text">${esc(n.text)}</div>
        ${macros.length ? `<div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;">${macros.map(m => Chip(m, 'wk3')).join('')}</div>` : ''}
      `,
    });
  }).join('') + `</div>`;
}

/** Mifflin-St Jeor BMR/TDEE calculator - a standalone tool, computes client-side only, nothing saved. */
/**
 * Export/import for the website - the same full-backup JSON shape the phone app uses
 * (Settings → Export/Import there), so a file exported from one works on the other. The phone
 * uses native Filesystem/Share plugins since there's no such thing as a browser download there;
 * the website uses the standard web equivalent - a Blob + a hidden download link for export, a
 * plain file input for import.
 */
function renderSettings() {
  return `
    <h2 class="section-title">Settings</h2>
    ${appearanceSettingsHtml()}
    ${Card({
      accent: 'habit',
      content: `
        <div class="modal-sub-title" style="margin-top:0;">Backup</div> ${infoToggle("Export saves everything to one JSON file, the same format the phone app uses. Restore replaces everything here with what's in the file. To add a single workout, plan or program, use Import on its own page instead.")}
        <div class="w-dim" style="margin-top:12px;font-size:13px;">Export everything (full backup) or only parts. ${wHidePrivate() ? 'Private habits are left out ("Hide private habits" is on).' : 'Private habits are included.'}</div>
        <div id="exportSections" style="display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:8px;">
          ${ExportSections.SECTIONS.map(sec => `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;" title="${esc(sec.hint)}"><input type="checkbox" value="${sec.id}" style="width:auto;" ${wExportChoice().includes(sec.id) ? 'checked' : ''} /> ${esc(sec.label)}</label>`).join('')}
        </div>
        <div style="display:flex;gap:10px;max-width:320px;margin-top:12px;">
          <button class="add-btn" style="margin-bottom:0;flex:1;" id="exportBackupBtn">Export (.json)</button>
        </div>
        <div style="display:flex;gap:10px;max-width:320px;margin-top:10px;">
          <button class="add-btn" style="margin-bottom:0;flex:1;" id="importBackupBtn">Restore full backup (.json)</button>
          <input type="file" id="importBackupFile" accept="application/json" hidden />
        </div>
      `,
    })}
    ${Card({
      accent: 'habit',
      content: `
        <div class="modal-sub-title" style="margin-top:0;">Habits</div>
        <label style="display:flex;align-items:center;gap:10px;margin-top:10px;cursor:pointer;"><input type="checkbox" id="hidePrivateCb" ${wHidePrivate() ? 'checked' : ''} style="width:auto;" /> Hide private habits</label>
        <p style="color:var(--text-dim);font-size:13px;margin-top:6px;">Habits marked private disappear from every page in this browser, e.g. while sharing your screen. Nothing is deleted. Mark a habit private when editing it.</p>
      `,
    })}
    ${wAISettingsCard()}
    ${Card({
      accent: 'rust',
      content: `
        <div class="modal-sub-title" style="margin-top:0;">Delete account</div>
        <p style="color:var(--text-dim);font-size:13px;margin-top:4px;">Permanently deletes your account and everything stored in it. This cannot be undone - export a backup first if you want to keep a copy.</p>
        ${delBtn('Delete my account', 'id="deleteAccountBtn" style="margin-top:10px;"')}
      `,
    })}
  `;
}

const W_EXPORT_CHOICE_KEY = 'compound_export_sections';
function wExportChoice() {
  try { const v = JSON.parse(localStorage.getItem(W_EXPORT_CHOICE_KEY) || 'null'); if (Array.isArray(v) && v.length) return v; } catch (e) { /* ignore */ }
  return ExportSections.ALL_SECTION_IDS;
}

function wireSettings() {
  wireAISettings();
  wireAppearanceSettings(render);
  const hp = document.getElementById('hidePrivateCb');
  if (hp) hp.onchange = () => { try { localStorage.setItem(W_HIDE_PRIVATE_KEY, hp.checked ? 'true' : 'false'); } catch (e) { /* ignore */ } render(); };
  const exportBtn = document.getElementById('exportBackupBtn');
  if (exportBtn) exportBtn.onclick = () => {
    const ids = [...document.querySelectorAll('#exportSections input:checked')].map(i => i.value);
    if (!ids.length) { alert('Tick at least one thing to export.'); return; }
    try { localStorage.setItem(W_EXPORT_CHOICE_KEY, JSON.stringify(ids)); } catch (e) { /* ignore */ }
    const json = JSON.stringify(ExportSections.buildExport(backup, ids, { hidePrivate: wHidePrivate() }), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `compound-${ExportSections.exportFileTag(ids)}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const importBtn = document.getElementById('importBackupBtn');
  const importFile = document.getElementById('importBackupFile');
  if (importBtn && importFile) {
    importBtn.onclick = () => importFile.click();
    importFile.onchange = async () => {
      const file = importFile.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        let parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') throw new Error('Not a valid backup file');

        // shared workout/plan/program - adds to the library, never touches or replaces anything already here
        if (parsed.shareType === 'workout' || parsed.shareType === 'plan' || parsed.shareType === 'program') {
          importFile.value = '';
          confirmAndMergeShare(parsed);
          return;
        }

        // full backup replaces everything; a partial export only replaces what's in it
        if (!ExportSections.isImportable(parsed)) throw new Error('Not a Compound backup');
        const parts = ExportSections.importLabels(parsed);
        const ok = await confirmDelete(parts
          ? `Import "${file.name}"? It only has: ${parts.join(', ')}. Those get replaced with what's in the file, everything else stays. This can't be undone.`
          : `Import "${file.name}"? This replaces everything currently shown here - programs, plans, workouts, habits, everything - with what's in the file. This can't be undone.`);
        importFile.value = '';
        if (!ok) return;
        parsed = ExportSections.applyImport(backup, parsed);
        backup = parsed;
        migrateIntervalHistory(backup);
        saveAndPush();
        render();
      } catch (e) {
        console.error(e);
        alert('Could not import that file - make sure it\'s an Compound backup .json file.');
      }
    };
  }

  const deleteAccountBtn = document.getElementById('deleteAccountBtn');
  if (deleteAccountBtn) {
    deleteAccountBtn.onclick = async () => {
      const firstOk = await confirmDelete('Delete your account and everything in it? This includes every workout, habit, journal entry, and food note you\'ve ever logged. This cannot be undone.');
      if (!firstOk) return;
      const secondOk = await confirmDelete('This is your last chance to back out. There is no way to recover this data once it\'s deleted. Are you completely sure?');
      if (!secondOk) return;
      try {
        await deleteAccountAndData(currentUid);
        // deleteAccountAndData already removed the Firestore data even if the auth deletion
        // below throws, so there's nothing further to clean up on a requires-recent-login
        // failure - just tell the person their data is already gone and how to finish up.
      } catch (e) {
        console.error(e);
        if (e.code === 'auth/requires-recent-login') {
          alert('Your data has been deleted. To finish removing your account itself, please sign out and sign back in, then try "Delete my account" once more.');
          return;
        }
        alert('Something went wrong deleting your account. Please try again, or contact support if this keeps happening.');
      }
    };
  }
}

function renderCalculator() {
  const latestWeight = Object.values(backup.weightEntries || {}).sort((a, b) => b.date.localeCompare(a.date))[0];
  return `
    <h2 class="section-title" style="display:inline-block;">Calorie Calculator</h2>${infoToggle('Uses the Mifflin-St Jeor formula for a rough estimate. Not medical advice, just a reasonable starting point you can adjust once you see how your actual weight responds over a few weeks.')}
    <div style="margin-top:20px;"></div>
    ${Card({
      accent: 'habit',
      content: `
        <div style="display:flex;gap:32px;flex-wrap:wrap;width:100%;">
          <div style="min-width:280px;max-width:340px;">
            <div class="field"><label>Sex</label>
              <select id="calcSex" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:9px 10px;color:var(--text);font-family:inherit;font-size:14px;">
                <option value="male">Male</option><option value="female">Female</option>
              </select>
            </div>
            <div class="field"><label>Age</label><input type="number" id="calcAge" value="25" /></div>
            <div class="field"><label>Height (cm)</label><input type="number" id="calcHeight" value="177" /></div>
            <div class="field">
              <label>Weight (kg)</label>
              ${latestWeight
                ? `<div style="background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:9px 10px;color:var(--text);font-size:14px;">${latestWeight.weightKg} kg <span style="color:var(--text-faint);font-size:12px;">(from your last log, ${esc(latestWeight.date)})</span></div>
                   <input type="hidden" id="calcWeight" value="${latestWeight.weightKg}" />`
                : `<input type="number" step="0.1" id="calcWeight" placeholder="e.g. 87.5" />
                   <div style="font-size:12px;color:var(--text-faint);margin-top:4px;">No weight logged yet - <a href="#" data-action="jump-weight" style="color:var(--habit);">log one</a> to have this fill in automatically.</div>`}
            </div>
            <div class="field"><label>Activity level</label>
              <select id="calcActivity" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:9px 10px;color:var(--text);font-family:inherit;font-size:14px;">
                <option value="1.2">Sedentary (little/no exercise)</option>
                <option value="1.375">Light (1-3 days/week)</option>
                <option value="1.55" selected>Moderate (3-5 days/week)</option>
                <option value="1.725">Active (6-7 days/week)</option>
                <option value="1.9">Very active (physical job + training)</option>
              </select>
            </div>
          </div>
          <div id="calcResults" style="flex:1;min-width:280px;"></div>
        </div>
      `,
    })}
  `;
}

function wireCalculator() {
  const inputs = ['calcSex', 'calcAge', 'calcHeight', 'calcWeight', 'calcActivity'].map(id => document.getElementById(id));
  const results = document.getElementById('calcResults');
  function recompute() {
    const [sex, age, height, weight, activity] = inputs.map(i => i.value);
    const a = parseFloat(age), h = parseFloat(height), w = parseFloat(weight), act = parseFloat(activity);
    if (!a || !h || !w) { results.innerHTML = '<p class="empty-note">Fill in your details to see results.</p>'; return; }
    const bmr = sex === 'male' ? (10 * w + 6.25 * h - 5 * a + 5) : (10 * w + 6.25 * h - 5 * a - 161);
    const tdee = bmr * act;
    results.innerHTML = `
      <div class="item-grid">
        <div class="item-card"><div><div class="item-sub">BMR</div><div class="item-name" style="font-size:20px;margin-top:4px;">${Math.round(bmr)} kcal</div></div></div>
        <div class="item-card"><div><div class="item-sub">Maintenance (TDEE)</div><div class="item-name" style="font-size:20px;margin-top:4px;">${Math.round(tdee)} kcal</div></div></div>
        <div class="item-card"><div><div class="item-sub">Mild deficit (lose ~0.25kg/wk)</div><div class="item-name" style="font-size:20px;margin-top:4px;">${Math.round(tdee - 275)} kcal</div></div></div>
        <div class="item-card"><div><div class="item-sub">Deficit (lose ~0.5kg/wk)</div><div class="item-name" style="font-size:20px;margin-top:4px;">${Math.round(tdee - 550)} kcal</div></div></div>
        <div class="item-card"><div><div class="item-sub">Mild surplus (gain ~0.25kg/wk)</div><div class="item-name" style="font-size:20px;margin-top:4px;">${Math.round(tdee + 275)} kcal</div></div></div>
      </div>
    `;
  }
  inputs.forEach(i => i.addEventListener('input', recompute));
  recompute();
}

let calendarYear = null;
let calendarMonth = null;

function renderCalendar() {
  const now = new Date();
  if (calendarYear == null) { calendarYear = now.getFullYear(); calendarMonth = now.getMonth(); }
  const y = calendarYear, m = calendarMonth;
  const todayStr = now.toISOString().slice(0, 10);
  const first = new Date(y, m, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const dow = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const sessions = Object.values(backup.sessions || {});
  const runs = Object.values(backup.runs || {});
  const habitLogs = Object.values(backup.habitLogs || {}).filter(l => wHabitVisible(backup.habits[l.habitId]));

  let cells = dow.map(d => `<div class="web-cal-dow">${d}</div>`).join('');
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const isToday = ds === todayStr;
    const daySessions = sessions.filter(s => s.date === ds);
    const dayRuns = runs.filter(r => r.date === ds);
    const dayHabits = habitLogs.filter(l => l.date === ds);
    const total = daySessions.length + dayRuns.length + dayHabits.length;
    // One habit dot total per day, not one per habit logged - matches the phone app's convention
    // (a day either has habit activity or doesn't; it isn't trying to convey how many).
    const dots = [...daySessions.map(s => colorChip(s.color)), ...dayRuns.map(() => 'c-green'), ...(dayHabits.length ? ['c-habit'] : [])].slice(0, 4)
      .map(c => `<span class="web-cal-dot ${c}" style="background:var(--${c.replace('c-', '')});"></span>`).join('');
    const openAttr = total ? ` data-open="day:${ds}" style="cursor:pointer;${d === 1 ? `grid-column-start:${startOffset + 1};` : ''}"` : (d === 1 ? ` style="grid-column-start:${startOffset + 1};"` : '');
    cells += `<div class="web-cal-day${total ? ' has-entry' : ''}${isToday ? ' today' : ''}"${openAttr}>${d}${dots ? `<div class="web-cal-dots">${dots}</div>` : ''}</div>`;
  }
  const monthSessions = sessions.filter(s => s.date.startsWith(`${y}-${String(m + 1).padStart(2, '0')}`));
  const monthRuns = runs.filter(r => r.date.startsWith(`${y}-${String(m + 1).padStart(2, '0')}`));
  const activeDays = new Set([...monthSessions, ...monthRuns].map(x => x.date)).size;
  const activePct = Math.round((activeDays / daysInMonth) * 100);
  return `
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:20px;">
      <h2 class="section-title" style="margin-bottom:0;">Calendar - ${new Date(y, m).toLocaleString('en', { month: 'long' })} ${y}</h2>
      <button class="add-btn" style="margin-bottom:0;" data-action="cal-prev">‹ Prev</button>
      <button class="add-btn" style="margin-bottom:0;" data-action="cal-next">Next ›</button>
      <button class="add-btn" style="margin-bottom:0;" data-action="cal-today">Today</button>
    </div>
    <div style="display:flex;gap:24px;align-items:center;margin-bottom:24px;">
      <div><div class="item-sub">Workouts</div><div class="item-name" style="font-size:20px;">${monthSessions.length}</div></div>
      <div><div class="item-sub">Runs</div><div class="item-name" style="font-size:20px;">${monthRuns.length}</div></div>
      <div style="flex:1;max-width:220px;">
        <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-faint);margin-bottom:4px;"><span>Active days</span><span>${activePct}%</span></div>
        <div class="progress-track"><div class="progress-fill" style="width:${activePct}%;"></div></div>
      </div>
    </div>
    <div class="web-cal-grid">${cells}</div>`;
}

// =====================================================================
// WIDE LAYOUT (Nov 2026)
// Mac-style panes for wide screens: a list on the left, the selected
// item in the middle, details on the right. Below 1600px the details
// panel moves under the middle pane; below 900px everything stacks.
// Styles: wide.css. Each section's old renderer is kept above, unused.
// =====================================================================

const W_SVG = (p, cls = 'w-ic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const W_CHECK = '<svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const W_SEARCH_IC = W_SVG('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>');
const W_TRASH_IC = W_SVG('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>');

function wLayout({ title, toolbar = '', list = '', pane = '', insp = '', listClass = '', paneClass = '', insPos = '' }) {
  return `<div class="wv">
    <div class="w-tb"><h1>${title}</h1><div class="w-sp"></div>${toolbar}</div>
    <div class="w-body">
      ${list ? `<aside class="w-list ${listClass}">${list}</aside>` : ''}
      <div class="w-main ${insPos ? 'ins-' + insPos : ''}"><section class="w-pane ${paneClass}">${pane}</section>${insp ? `<aside class="w-insp">${insp}</aside>` : ''}</div>
    </div>
  </div>`;
}
function wSearch(ph) { return `<label class="w-search">${W_SEARCH_IC}<input type="search" class="w-search-input" placeholder="${esc(ph)}" /></label>`; }
function wRing(pct, color = 'var(--habit)', size = 22, w = 3.5) {
  const r = (size - w) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0));
  return `<svg class="w-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="${w}"/>${p > 0 ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${(c * p / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` : ''}</svg>`;
}
const W_X = '<svg viewBox="0 0 24 24"><path d="M8 8l8 8M16 8l-8 8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
function wCirc(state, color = 'var(--habit)', attrs = '') {
  if (state === 'rest') state = 'nd rest'; // rest day of a weekly habit looks like a not-due day
  return `<span class="w-circ ${state}" style="--c:${color}" ${attrs}${state === 'nd rest' ? ' title="Rest day: weekly target reached"' : ''}>${state === 'done' ? W_CHECK : ''}</span>`;
}
function wFmt(ds, year = false) {
  if (!ds) return '';
  return new Date(ds + 'T00:00:00').toLocaleDateString('en-GB', year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
}
function wNum(v) { if (v == null || v === '') return null; const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; }
function wE1rm(w, r) { return w * (1 + r / 30); }
function wColor(c) { return `var(--${c || 'rust'})`; }
function wItem(it) {
  if (it.type === 'workout') { const w = (backup.workouts || {})[it.id]; return w ? { name: w.name, color: wColor(w.color), type: 'workout', obj: w } : null; }
  const r = (backup.runTemplates || {})[it.id]; return r ? { name: r.name, color: wColor(r.color || 'green'), type: 'run', obj: r } : null;
}
function wTargetText(t) {
  if (!t || (!t.sets && !t.repsMin && !t.repsMax)) return '';
  const reps = t.repsMin && t.repsMax && t.repsMax !== t.repsMin ? `${t.repsMin}-${t.repsMax}` : (t.repsMin || t.repsMax || '');
  return `${t.sets || '?'} × ${reps}`;
}
/** Every session that logged this exercise, oldest first, with its best set by estimated 1RM. */
function wExerciseHistory(eid) {
  return Object.values(backup.sessions || {}).sort((a, b) => a.date.localeCompare(b.date)).flatMap(s => {
    const e = (s.entries || []).find(x => x.exerciseId === eid);
    if (!e) return [];
    const sets = (e.sets || []).map(st => ({ w: wNum(st.weight), r: wNum(st.reps), raw: st })).filter(x => x.r);
    const scored = sets.filter(x => x.w != null && x.w > 0);
    const best = scored.length ? scored.reduce((a, b) => wE1rm(b.w, b.r) > wE1rm(a.w, a.r) ? b : a) : null;
    return [{ date: s.date, sessionId: s.id, workoutName: s.workoutName, sets, best, e1: best ? wE1rm(best.w, best.r) : null }];
  });
}
function wSpark(vals, w = 150, h = 30) {
  vals = vals.filter(v => v != null);
  if (vals.length < 2) return '<span class="w-dim">-</span>';
  const lo = Math.min(...vals), hi = Math.max(...vals) > lo ? Math.max(...vals) : lo + 1;
  const pts = vals.map((v, i) => `${(i * (w - 6) / (vals.length - 1) + 3).toFixed(0)},${(h - 3 - (v - lo) / (hi - lo) * (h - 6)).toFixed(0)}`);
  const [lx, ly] = pts[pts.length - 1].split(',');
  return `<svg width="${w}" height="${h}" class="w-spark"><polyline points="${pts.join(' ')}" fill="none" stroke="var(--habit)" stroke-width="2" stroke-linejoin="round"/><circle cx="${lx}" cy="${ly}" r="3" fill="var(--habit)"/></svg>`;
}
/** Line/area chart that fills its card. points: [{ds, y}] sorted by date. */
/* Charts are drawn after the page is on screen, at the box's real pixel width, so text and dots
 * never get stretched on a wide monitor. wDrawCharts() runs after every render and on resize. */
let wChartQueue = [], wChartN = 0;
function wChartBox(height, draw) {
  const id = `wchart${++wChartN}`;
  wChartQueue.push({ id, draw });
  return `<div class="w-chartbox" id="${id}" style="height:${height}px"></div>`;
}
function wDrawCharts() {
  wChartQueue.forEach(c => { const el = document.getElementById(c.id); if (el && el.clientWidth) el.innerHTML = c.draw(el.clientWidth); });
}
window.addEventListener('resize', () => { clearTimeout(window.__wcT); window.__wcT = setTimeout(wDrawCharts, 120); });
function wLineChart(points, opts = {}) {
  if (points.length < 2) return `<p class="w-empty">${points.length ? 'Log one more to see a trend.' : 'Nothing logged yet.'}</p>`;
  return wChartBox(opts.height || 300, W => wLineChartSvg(points, W, opts));
}
function wLineChartSvg(points, W, { height = 300, unit = '', area = true, color = 'var(--habit)', goal = null } = {}) {
  const H = height, L = 14, R = 70, T = 16, B = 30;
  const ys = points.map(p => p.y).concat(goal != null ? [goal] : []);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const pad = Math.max(0.5, (hi - lo) * 0.12); lo -= pad; hi += pad;
  const t0 = new Date(points[0].ds + 'T00:00:00').getTime(), t1 = new Date(points[points.length - 1].ds + 'T00:00:00').getTime();
  const X = ds => L + ((new Date(ds + 'T00:00:00').getTime() - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const span = hi - lo, step = span > 40 ? 10 : span > 16 ? 5 : span > 6 ? 2 : span > 3 ? 1 : 0.5;
  let grid = '';
  for (let g = Math.ceil(lo / step) * step; g <= hi; g += step) grid += `<line x1="${L}" x2="${W - R + 6}" y1="${Y(g).toFixed(1)}" y2="${Y(g).toFixed(1)}" class="w-gl"/><text x="${W - R + 12}" y="${(Y(g) + 4).toFixed(1)}" class="w-gt">${+g.toFixed(1)}${unit}</text>`;
  const line = points.map(p => `${X(p.ds).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const n = points.length;
  // date labels: never closer than 70px; the last date always shows
  const keep = [];
  const lastX = X(points[n - 1].ds);
  points.forEach((p, i) => { const x = X(p.ds); if ((!keep.length || x - X(points[keep[keep.length - 1]].ds) >= 70) && (i === n - 1 || lastX - x >= 70)) keep.push(i); });
  if (keep[keep.length - 1] !== n - 1) keep.push(n - 1);
  const labels = keep.map(i => { const p = points[i]; return `<text x="${X(p.ds).toFixed(1)}" y="${H - 8}" class="w-gt" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${wFmt(p.ds)}</text>`; }).join('');
  const dots = n <= 60 ? points.map(p => `<circle cx="${X(p.ds).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="4" fill="${color}" stroke="var(--card)" stroke-width="2"/>`).join('') : '';
  const goalLine = goal != null ? `<line x1="${L}" x2="${W - R + 6}" y1="${Y(goal).toFixed(1)}" y2="${Y(goal).toFixed(1)}" stroke="var(--green)" stroke-dasharray="7 6" stroke-width="1.5"/><text x="${L + 4}" y="${(Y(goal) - 7).toFixed(1)}" class="w-gt" style="fill:var(--green)">Goal ${goal}${unit}</text>` : '';
  const fill = area ? `<polygon points="${X(points[0].ds).toFixed(1)},${H - B} ${line} ${X(points[n - 1].ds).toFixed(1)},${H - B}" fill="url(#wgrad)"/>` : '';
  return `<svg class="w-chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="wgrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>${grid}${goalLine}${fill}<polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" />${dots}${labels}</svg>`;
}
function wPace(p) {
  if (p == null || p === '') return null;
  const s = String(p).trim().replace(',', '.');
  if (s.includes(':')) { const [a, b] = s.split(':'); return (+a) + (+b || 0) / 60; }
  if (s.includes('.')) { const [a, b] = s.split('.'); return (+a) + (+(b.padEnd(2, '0').slice(0, 2)) || 0) / 60; }
  const v = +s; return isNaN(v) ? null : v;
}
function wPaceStr(v) { if (!v) return '-'; let m = Math.floor(v), s = Math.round((v - m) * 60); if (s === 60) { m++; s = 0; } return `${m}:${String(s).padStart(2, '0')}`; }
function wHabitMeta(h) {
  const bits = [];
  if (h.weeklyTarget) bits.push(`${h.weeklyTarget}× per week`);
  else if (h.intervalDays && h.intervalDays > 1) bits.push(`Every ${h.intervalDays} days`);
  else bits.push('Daily');
  if (h.autoTrack) bits.push('Auto');
  return bits.join(' · ');
}
function wLogDatesByHabit() {
  const m = new Map(wHabits().map(h => [h.id, []]));
  Object.values(backup.habitLogs || {}).forEach(l => { if (m.has(l.habitId)) m.get(l.habitId).push(l.date); });
  m.forEach(v => v.sort());
  return m;
}
function wLS(key, fallback = null) { try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; } }
function wSetLS(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* private mode */ } }

let wToastTimer = null;
function wToast(msg, undoLabel = null, undoFn = null) {
  let el = document.getElementById('wToast');
  if (!el) { el = document.createElement('div'); el.id = 'wToast'; el.className = 'w-toast'; document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(msg)}</span>${undoLabel ? `<button>${esc(undoLabel)}</button>` : ''}`;
  el.classList.add('show');
  if (undoLabel) el.querySelector('button').onclick = () => { el.classList.remove('show'); undoFn(); };
  clearTimeout(wToastTimer);
  wToastTimer = setTimeout(() => el.classList.remove('show'), 6000);
}

// client-side search: any .w-search-input filters [data-q] rows inside the same .w-list / .w-insp / .w-pane
$content.addEventListener('input', (e) => {
  const inp = e.target.closest('.w-search-input');
  if (!inp) return;
  const q = inp.value.trim().toLowerCase();
  const scope = inp.closest('.w-list, .w-insp, .w-pane') || $content;
  scope.querySelectorAll('[data-q]').forEach(el => { el.hidden = q ? !el.dataset.q.includes(q) : el.classList.contains('w-only-search'); });
  scope.querySelectorAll('.w-lh').forEach(h => {
    let n = h.nextElementSibling, any = false;
    while (n && !n.classList.contains('w-lh')) { if (n.matches('[data-q]') && !n.hidden) any = true; n = n.nextElementSibling; }
    h.hidden = !!q && !any;
  });
});

/** Moves straight to an item in another section (e.g. a workout from inside a plan). */
function wGoto(section, type, id) {
  navigateToSection(section);
  if (type) { detailView = { type, id, editing: false }; render(); }
}

// ---------------------------------------------------------------- Calendar
let wCalSel = null;

function renderCalendarW() {
  const now = new Date();
  const today = localToday();
  if (calendarYear == null) { calendarYear = now.getFullYear(); calendarMonth = now.getMonth(); }
  const y = calendarYear, m = calendarMonth;
  if (!wCalSel) wCalSel = today;
  const first = `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const start = dashMonday(first);
  const habits = wHabits();
  const logDates = wLogDatesByHabit();
  const sessions = Object.values(backup.sessions || {}), runs = Object.values(backup.runs || {});
  const food = Object.values(backup.foodNotes || {}), journal = Object.values(backup.journalEntries || {});
  const weights = Object.values(backup.weightEntries || {});
  let cells = '', rows = 0;
  for (let i = 0; i < 42; i++) {
    const ds = dashAddDays(start, i);
    if (i % 7 === 0) { if (i >= 28 && new Date(ds + 'T00:00:00').getMonth() !== m) break; rows++; }
    const out = new Date(ds + 'T00:00:00').getMonth() !== m;
    let chips = '';
    sessions.filter(s => s.date === ds).forEach(s => { chips += `<div class="w-chip" style="--c:${wColor(s.color)}">${esc(s.workoutName)}</div>`; });
    runs.filter(r => r.date === ds).forEach(r => { chips += `<div class="w-chip" style="--c:var(--green)">${esc(String(r.distance))} km run</div>`; });
    const extras = [weights.some(w => w.date === ds) ? 'Weight' : '', food.some(f => f.date === ds) ? 'Food' : '', journal.some(j => j.date === ds) ? 'Journal' : ''].filter(Boolean);
    if (extras.length) chips += `<div class="w-cal-extra">${extras.join(' · ')}</div>`;
    let ring = '';
    if (!out && ds <= today && habits.length) {
      const f = dashDayFraction(habits, logDates, ds);
      if (f != null) ring = wRing(Math.round(f * 100), dashWeekColor(ds), 20, 3.2);
    }
    const cls = [out ? 'out' : '', ds === today ? 'today' : '', ds === wCalSel ? 'sel' : '', ds > today ? 'fut' : ''].join(' ');
    cells += `<div class="w-cal-cell ${cls}" data-action="cal-sel:${ds}"><div class="w-cal-ch">${ring}<span class="w-dn">${+ds.slice(8)}</span></div>${chips}</div>`;
  }
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="w-cal-dow">${d}</div>`).join('');
  const pane = `<div class="w-cal" style="--rows:${rows}"><div class="w-cal-grid">${dow}${cells}</div>
    <div class="w-legend"><span><i style="background:var(--rust)"></i>Workout, in its color</span><span><i style="background:var(--green)"></i>Run</span><span>${wRing(70, 'var(--habit)', 16, 3)}Share of habits done</span></div></div>`;
  return wLayout({
    title: new Date(y, m, 1).toLocaleString('en', { month: 'long', year: 'numeric' }),
    toolbar: `<button class="w-btn icon" data-action="cal-prev">‹</button><button class="w-btn" data-action="cal-today">Today</button><button class="w-btn icon" data-action="cal-next">›</button>`,
    pane, insp: wDayPanel(wCalSel, habits, logDates), paneClass: 'w-pane-cal', insPos: 'side',
  });
}

function wDayPanel(ds, habits, logDates) {
  const today = localToday();
  const d = new Date(ds + 'T00:00:00');
  const sessions = Object.values(backup.sessions || {}).filter(s => s.date === ds);
  const runs = Object.values(backup.runs || {}).filter(r => r.date === ds);
  const food = Object.values(backup.foodNotes || {}).filter(f => f.date === ds);
  const journal = Object.values(backup.journalEntries || {}).filter(j => j.date === ds);
  const weight = Object.values(backup.weightEntries || {}).find(w => w.date === ds);
  const training = sessions.map(s => `<div class="w-card w-sess"><div class="w-sess-h"><i style="background:${wColor(s.color)}"></i><b>${esc(s.workoutName)}</b>${s.rpe ? `<span class="w-dim">RPE ${s.rpe}</span>` : ''}</div>
      ${(s.entries || []).map(e => `<div class="w-exr"><span>${esc(e.exerciseName)}</span><em>${(e.sets || []).filter(x => x.reps).map(x => `${x.weight || '-'}×${x.reps}`).join(' · ')}</em></div>`).join('')}</div>`).join('')
    + runs.map(r => `<div class="w-card w-sess" data-action="edit-run:${r.id}"><div class="w-sess-h"><i style="background:var(--green)"></i><b>${esc(String(r.distance))} km run</b><span class="w-dim">${r.pace ? wPaceStr(wPace(r.pace)) + ' /km' : ''}</span></div>${r.notes || r.structure ? `<div class="w-dim" style="margin-top:4px">${esc(r.notes || r.structure)}</div>` : ''}</div>`).join('');
  const hab = habits.slice().sort((a, b) => a.name.localeCompare(b.name)).map(h => {
    const done = logDates.get(h.id).includes(ds);
    const due = isHabitDueOn(h, ds, logDates.get(h.id));
    const can = ds <= today;
    const rest = isHabitRestDay(h, ds, logDates.get(h.id));
    return `<div class="w-row ${can ? 'tap' : ''}" ${can ? `data-action="toggle-habit-date:${h.id}|${ds}"` : ''}>${wCirc(done ? 'done' : rest ? 'rest' : (due ? '' : 'nd'), dashWeekColor(ds))}<span class="w-grow">${esc(h.name)}${rest ? ' <small class="w-dim">rest day</small>' : ''}</span></div>`;
  }).join('');
  const doneN = habits.filter(h => logDates.get(h.id).includes(ds)).length;
  return `<div><div class="w-h2">${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>${weight ? `<div class="w-dim">Weight ${weight.weightKg} kg</div>` : ''}</div>
    <div><div class="w-lbl">Training ${sessions.length ? `<a data-open="day:${ds}">Manage</a>` : ''}</div>${training || '<div class="w-card w-dim">Rest day</div>'}</div>
    ${habits.length ? `<div><div class="w-lbl">Habits · ${doneN} of ${habits.length}</div><div class="w-card w-list-card">${hab}</div></div>` : ''}
    <div><div class="w-lbl">Food <a data-action="add-food">Add</a></div>${food.length ? food.map(f => `<div class="w-card w-tap" data-action="food-edit:${f.id}">${esc(f.text)}</div>`).join('') : '<div class="w-card w-dim">Nothing logged</div>'}</div>
    ${journal.length ? `<div><div class="w-lbl">Journal</div>${journal.map(j => `<div class="w-card w-tap" data-action="goto-journal:${j.id}"><div class="w-clamp">${esc(j.text)}</div></div>`).join('')}</div>` : ''}`;
}

// ---------------------------------------------------------------- Programs
function wProgramInfo(p) {
  const st = programState(p);
  const total = st.weeks.reduce((a, w) => a + (w.daily ? w.daysTotal : w.totalCount), 0);
  const done = st.weeks.reduce((a, w) => a + (w.status === 'done' ? (w.daily ? w.daysTotal : w.totalCount) : (w.daily ? w.daysDone : w.doneCount)), 0);
  const logIds = Object.values((p.progress || {}).done || {}).flat();
  const dates = logIds.map(id => ((backup.sessions || {})[id] || (backup.runs || {})[id] || {}).date).filter(Boolean).sort();
  const current = p.id === getCurrentProgramId();
  const started = dates.length > 0 || (p.progress && (p.progress.skipped || []).length > 0);
  const status = current ? 'current' : st.finished ? 'finished' : started ? 'stopped' : 'notstarted';
  return { st, total, done, pct: total ? Math.round(100 * done / total) : 0, dates, status, current };
}

function renderProgramsW(selId) {
  const programs = Object.values(backup.programs || {});
  const toolbar = `<button class="w-btn" data-action="import-share:program">Import</button><button class="w-btn p" data-action="new-program">+ New Program</button>`;
  if (!programs.length) return wLayout({ title: 'Programs', toolbar, pane: '<p class="w-empty">No programs yet. Create one, or import a .json file.</p>' });
  const infos = new Map(programs.map(p => [p.id, wProgramInfo(p)]));
  const sel = (selId && backup.programs[selId]) || backup.programs[getCurrentProgramId()] || programs[0];
  const groups = [['current', 'Current'], ['stopped', 'Not finished'], ['finished', 'Finished'], ['notstarted', 'Not started']];
  let list = wSearch('Search programs');
  groups.forEach(([key, label]) => {
    const ps = programs.filter(p => infos.get(p.id).status === key).sort((a, b) => a.name.localeCompare(b.name));
    if (!ps.length) return;
    list += `<div class="w-lh">${label}</div>`;
    ps.forEach(p => {
      const inf = infos.get(p.id);
      const ci = inf.st.currentIndex;
      const sub = key === 'current' ? (ci >= 0 ? `Week ${ci + 1} of ${p.weeks.length} · ${inf.pct}%` : 'All weeks done')
        : key === 'finished' ? `Finished${inf.dates.length ? ' ' + wFmt(inf.dates[inf.dates.length - 1], true) : ''}`
        : key === 'stopped' ? `Stopped · ${inf.pct}% done` : `${p.weeks.length} weeks · ready to start`;
      list += `<div class="w-li ${p.id === sel.id ? 'on' : ''}" data-open="program:${p.id}" data-q="${esc(p.name.toLowerCase())}">${wRing(inf.pct, key === 'finished' ? 'var(--green)' : 'var(--habit)', 30, 4)}<div class="w-t"><b>${esc(p.name)}</b><small>${sub}</small></div></div>`;
    });
  });

  const inf = infos.get(sel.id), st = inf.st;
  const ci = st.currentIndex;
  const weeksLeft = st.weeks.filter(w => w.status === 'current' || w.status === 'upcoming').length;
  const statusLabel = { current: 'Current program', finished: 'Finished program', stopped: 'Not finished', notstarted: 'Not started yet' }[inf.status];
  const tl = st.weeks.map(w => {
    const f = w.daily ? (w.daysDone / w.daysTotal) : (w.totalCount ? w.doneCount / w.totalCount : 1);
    const cls = w.status === 'done' ? 'f' : w.status === 'skipped' ? 's' : f > 0 ? 'p' : '';
    return `<i class="${cls}" style="--f:${Math.round(f * 100)}%"></i>`;
  }).join('');
  const cols = st.weeks.map((w, i) => {
    const pill = w.status === 'current' && inf.status === 'current' ? '<span class="w-pill acc">Now</span>' : w.status === 'done' ? '<span class="w-pill ok">Done</span>' : w.status === 'skipped' ? '<span class="w-pill">Skipped</span>' : '';
    const f = w.daily ? (w.daysDone / w.daysTotal) : (w.totalCount ? w.doneCount / w.totalCount : 0);
    const items = w.items.map((it, j) => {
      const info = wItem(it);
      const done = w.doneFlags[j] || w.status === 'done';
      return `<div class="w-wi ${done ? 'd' : ''}">${wCirc(done ? 'done' : (w.status === 'skipped' ? 'nd' : ''))}<i style="background:${info ? info.color : '#888'}"></i><span class="w-grow">${esc(info ? info.name : '?')}</span></div>`;
    }).join('') || '<div class="w-dim" style="padding:8px 0">No plan set</div>';
    const act = w.status === 'current' && inf.status !== 'finished' ? `<a class="w-link" data-action="program-skip-week:${w.week.id}">Skip week</a>` : w.status === 'skipped' ? `<a class="w-link" data-action="program-unskip-week:${w.week.id}">Undo skip</a>` : '';
    return `<div class="w-wk ${w.status === 'current' && inf.status === 'current' ? 'cur' : ''} ${w.status}">
      <div class="w-wk-h"><b>${esc(w.week.label || `Week ${i + 1}`)}</b>${pill}</div>
      <div class="w-dim w-wk-note">${esc(w.week.note || (w.plan ? w.plan.name : ''))}</div>
      <div class="w-bar"><i style="width:${Math.round(f * 100)}%"></i></div>
      ${items}
      <div class="w-wk-f">${w.plan ? `<a class="w-link" data-action="goto-plan:${w.plan.id}">Open plan</a>` : ''}${act}</div>
    </div>`;
  }).join('');

  // history: one bar per program that has logs (or is current), across the months involved
  const spans = programs.map(p => {
    const i2 = infos.get(p.id);
    if (!i2.dates.length && !i2.current) return null;
    const s = i2.dates[0] || localToday();
    let e = i2.dates[i2.dates.length - 1] || s;
    if (i2.current) { const left = i2.st.weeks.filter(w => w.status === 'current' || w.status === 'upcoming').length; e = dashAddDays(localToday(), left * 7); }
    return { p, s, e, i: i2 };
  }).filter(Boolean).sort((a, b) => a.s.localeCompare(b.s));
  let gantt = '';
  if (spans.length) {
    const g0 = spans[0].s.slice(0, 8) + '01';
    const lastEnd = spans.reduce((a, x) => x.e > a ? x.e : a, localToday());
    const ge = new Date(lastEnd + 'T00:00:00'); ge.setMonth(ge.getMonth() + 1, 1);
    const g1 = ge.toISOString().slice(0, 10);
    const total = Math.max(1, dayDiff(g0, g1));
    const X = ds => Math.max(0, Math.min(100, 100 * dayDiff(g0, ds) / total));
    let months = '';
    for (let d = new Date(g0 + 'T00:00:00'); d < ge; d.setMonth(d.getMonth() + 1)) {
      const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
      months += `<span style="left:${X(ds).toFixed(1)}%">${d.toLocaleString('en', { month: 'short' })}</span>`;
    }
    const bars = spans.map(({ p, s, e, i: i2 }) => {
      const col = i2.status === 'current' ? 'var(--habit)' : i2.status === 'finished' ? 'var(--green)' : '#8e8e93';
      const label = i2.status === 'current' ? `Now · ${i2.pct}%` : i2.status === 'finished' ? 'Finished' : `Stopped · ${i2.pct}% done`;
      return `<div class="w-gr" data-open="program:${p.id}"><span class="w-gn">${esc(p.name)}</span><div class="w-gt2"><div class="w-gb ${i2.status}" style="left:${X(s).toFixed(1)}%;width:${Math.max(2, X(e) - X(s)).toFixed(1)}%;--c:${col}"><span>${label}</span></div></div></div>`;
    }).join('');
    gantt = `<div class="w-lbl" style="margin-top:28px">Program history</div><div class="w-card w-gantt"><div class="w-gm">${months}<i class="w-now" style="left:${X(localToday()).toFixed(1)}%"></i></div>${bars}</div>`;
  }

  const pane = `<div class="w-hero"><div class="w-grow"><div class="w-dim">${statusLabel}</div><div class="w-h1">${esc(sel.name)}</div>${sel.goal ? `<div class="w-dim w-goal">${esc(sel.goal)}</div>` : ''}</div>
      <div class="w-hs"><small>Progress</small><b>${inf.pct}%</b><span>${inf.done} of ${inf.total} sessions</span></div>
      <div class="w-hs"><small>Week</small><b>${ci >= 0 ? ci + 1 : sel.weeks.length} <span>of ${sel.weeks.length}</span></b><span>${inf.dates.length ? 'started ' + wFmt(inf.dates[0]) : 'not started'}</span></div>
      ${inf.status === 'current' && weeksLeft ? `<div class="w-hs"><small>Ends around</small><b>${wFmt(dashAddDays(localToday(), weeksLeft * 7))}</b><span>if you stay on track</span></div>` : ''}</div>
    <div class="w-tl">${tl}</div>
    <div class="w-lbl" style="margin-top:22px">All ${sel.weeks.length} weeks <a data-action="detail-edit">Edit weeks</a></div>
    <div class="w-board" style="--n:${Math.min(sel.weeks.length || 1, 8)}">${cols}</div>${gantt}`;

  const ws = ci >= 0 ? st.weeks[ci] : null;
  const next = ws ? PP.nextItem(ws) : null;
  const nInfo = next ? wItem(next) : null;
  const upNext = nInfo ? `<div class="w-card"><div class="w-lbl">Up next</div><div class="w-h3">${esc(nInfo.name)}</div><div class="w-dim">${nInfo.type === 'workout' ? `${(nInfo.obj.exerciseIds || []).length} exercises` : 'Run'}</div>
      <div class="w-btns">${nInfo.type === 'workout' ? `<button class="w-btn p" data-action="workout-start:${next.id}">Start</button>` : `<button class="w-btn p" data-action="add-run">Log run</button>`}</div></div>` : '';
  const insp = `${inf.status === 'current' ? upNext : `<div class="w-card"><div class="w-lbl">Follow this program</div><div class="w-dim">Makes it the program shown on Today and the phone.</div><div class="w-btns"><button class="w-btn p" data-action="pin-program:${sel.id}">Make current</button></div></div>`}
    <div class="w-card"><div class="w-lbl">Actions</div>
      <div class="w-row tap" data-action="detail-edit"><span class="w-grow">Edit name, goal and weeks</span><span class="w-chev">›</span></div>
      <div class="w-row tap" data-action="program-restart"><span class="w-grow">Restart from week 1</span><span class="w-chev">›</span></div>
      <div class="w-row tap danger" data-action="program-delete"><span class="w-grow">Delete program</span></div></div>`;
  return wLayout({ title: 'Programs', toolbar, list, pane, insp, insPos: 'top' });
}

// ---------------------------------------------------------------- Plans
function wPlanPrograms() {
  const m = new Map();
  Object.values(backup.programs || {}).forEach(p => (p.weeks || []).forEach((w, i) => { if (w.planId) { if (!m.has(w.planId)) m.set(w.planId, []); m.get(w.planId).push({ p, i }); } }));
  return m;
}

function renderPlansW(selId) {
  const plans = Object.values(backup.plans || {});
  const toolbar = `<button class="w-btn" data-action="import-share:plan">Import</button><button class="w-btn p" data-action="new-plan">+ New Plan</button>`;
  if (!plans.length) return wLayout({ title: 'Plans', toolbar, pane: '<p class="w-empty">No plans yet.</p>' });
  const usage = wPlanPrograms();
  let defId = null;
  const cur = backup.programs && backup.programs[getCurrentProgramId()];
  if (cur) { const ci = currentWeekIndex(cur); if (ci != null && cur.weeks[ci]) defId = cur.weeks[ci].planId; }
  const sel = (selId && backup.plans[selId]) || (defId && backup.plans[defId]) || plans[0];

  // list: grouped by program (current program first), weeks in order, then loose plans
  const progs = Object.values(backup.programs || {}).sort((a, b) => (b.id === getCurrentProgramId()) - (a.id === getCurrentProgramId()) || a.name.localeCompare(b.name));
  const seen = new Set();
  let list = wSearch(`Search ${plans.length} plans`);
  const row = (pl) => {
    const strip = (pl.itemOrder || []).map(it => { const i = wItem(it); return `<i style="background:${i ? i.color : '#666'}"></i>`; }).join('');
    return `<div class="w-li ${pl.id === sel.id ? 'on' : ''}" data-open="plan:${pl.id}" data-q="${esc(pl.name.toLowerCase())}"><div class="w-t"><b>${esc(pl.name)}</b><small class="w-strip">${strip}<span>${(pl.itemOrder || []).length} sessions</span></small></div></div>`;
  };
  progs.forEach(p => {
    const ps = (p.weeks || []).map(w => backup.plans[w.planId]).filter(pl => pl && !seen.has(pl.id));
    if (!ps.length) return;
    list += `<div class="w-lh">${esc(p.name)}</div>`;
    ps.forEach(pl => { seen.add(pl.id); list += row(pl); });
  });
  const loose = plans.filter(pl => !seen.has(pl.id)).sort((a, b) => a.name.localeCompare(b.name));
  if (loose.length) { list += `<div class="w-lh">Not in a program</div>`; loose.forEach(pl => { list += row(pl); }); }

  const items = (sel.itemOrder || []).map(it => ({ it, info: wItem(it) })).filter(x => x.info);
  let totalSets = 0, lifts = 0, runsN = 0;
  const muscles = {};
  const cols = items.map(({ it, info }, i) => {
    let body;
    if (info.type === 'workout') {
      lifts++;
      body = (info.obj.exerciseIds || []).map(eid => {
        const ex = (backup.exercises || {})[eid]; const t = (info.obj.targets || {})[eid];
        if (t && t.sets) { totalSets += t.sets; if (ex && ex.muscle) muscles[ex.muscle] = (muscles[ex.muscle] || 0) + t.sets; }
        return `<div class="w-er"><span class="w-grow">${esc(ex ? ex.name : '?')}</span><em>${wTargetText(t)}</em></div>`;
      }).join('');
    } else { runsN++; body = `<div class="w-dim" style="padding-top:8px">${esc(info.obj.goal || 'Run')}</div>`; }
    return `<div class="w-sc"><div class="w-sch" style="--c:${info.color}"><span class="w-num">${i + 1}</span><div class="w-grow"><b>${esc(info.name)}</b><small>${info.type === 'workout' ? `${(info.obj.exerciseIds || []).length} exercises` : 'Run'}</small></div></div>${body}
      <div class="w-sc-f">${info.type === 'workout' ? `<a class="w-link" data-action="goto-workout:${it.id}">Open</a><a class="w-link" data-action="workout-start:${it.id}">Start</a>` : `<a class="w-link" data-action="add-run">Log run</a>`}</div></div>`;
  }).join('') + `<div class="w-sc add" data-action="detail-edit">+ Add or reorder sessions</div>`;

  const used = usage.get(sel.id) || [];
  let prog = '';
  if (used.length) {
    const { p, i: weekIdx } = used[0];
    const eids = [];
    items.forEach(({ info }) => { if (info.type === 'workout') (info.obj.exerciseIds || []).forEach(e => { if (!eids.includes(e)) eids.push(e); }); });
    const target = (pl, eid) => {
      for (const it of (pl && pl.itemOrder) || []) {
        const w = it.type === 'workout' && backup.workouts[it.id];
        if (w && (w.exerciseIds || []).includes(eid)) return wTargetText((w.targets || {})[eid]) || '✓';
      }
      return '<span class="w-faint">-</span>';
    };
    const head = p.weeks.map((w, k) => `<th class="${k === weekIdx ? 'cur' : ''}">${esc(w.label || `W${k + 1}`).replace(/^Week /, 'W')}</th>`).join('');
    const trs = eids.map(eid => `<tr><td>${esc((backup.exercises[eid] || {}).name || '?')}</td>${p.weeks.map((w, k) => `<td class="${k === weekIdx ? 'cur' : ''}">${target(backup.plans[w.planId], eid)}</td>`).join('')}</tr>`).join('');
    if (eids.length) prog = `<div class="w-lbl" style="margin-top:28px">These exercises across ${esc(p.name)}</div><div class="w-card w-scroll-x" style="padding:6px 16px"><table class="w-pt"><tr><th></th>${head}</tr>${trs}</table></div>`;
  }
  const ctx = used.length ? `${esc(used[0].p.name)} · ${esc(used[0].p.weeks[used[0].i].label || `Week ${used[0].i + 1}`)}` : 'Not part of a program';
  const pane = `<div class="w-hero"><div class="w-grow"><div class="w-dim">${ctx}</div><div class="w-h1">${esc(sel.name)}</div>${sel.goal ? `<div class="w-dim w-goal">${esc(sel.goal)}</div>` : ''}</div>
      <div class="w-hs"><small>Sessions</small><b>${items.length}</b></div><div class="w-hs"><small>Lifting</small><b>${lifts}</b></div><div class="w-hs"><small>Runs</small><b>${runsN}</b></div><div class="w-hs"><small>Total sets</small><b>${totalSets || '-'}</b></div></div>
    <div class="w-lbl" style="margin-top:22px">The week, in order</div><div class="w-sboard">${cols}</div>${prog}`;
  const mus = Object.entries(muscles).sort((a, b) => b[1] - a[1]);
  const mx = mus.length ? mus[0][1] : 1;
  const insp = `<div class="w-card"><div class="w-lbl">Used in</div>${used.length ? used.map(({ p, i }) => `<div class="w-row tap" data-open="program:${p.id}"><span class="w-grow">${esc(p.name)}<small class="w-dim" style="display:block">${esc(p.weeks[i].label || `Week ${i + 1}`)}</small></span><span class="w-chev">›</span></div>`).join('') : '<div class="w-dim">Not in any program yet.</div>'}</div>
    <div class="w-card"><div class="w-lbl">Sets per muscle</div>${mus.length ? mus.map(([k, v]) => `<div class="w-mr"><span>${esc(k)}</span><div class="w-bar w-grow"><i style="width:${100 * v / mx}%"></i></div><em>${v}</em></div>`).join('') : '<div class="w-dim">Give your exercises a muscle group (Exercises › select one › Edit) to see this.</div>'}</div>
    <div class="w-card"><div class="w-lbl">Actions</div>
      <div class="w-row tap" data-action="detail-edit"><span class="w-grow">Edit plan</span><span class="w-chev">›</span></div>
      <div class="w-row tap" data-action="plan-dup:${sel.id}"><span class="w-grow">Duplicate</span><span class="w-chev">›</span></div>
      <div class="w-row tap danger" data-action="plan-delete"><span class="w-grow">Delete plan</span></div></div>`;
  return wLayout({ title: 'Plans', toolbar, list, pane, insp });
}

// ---------------------------------------------------------------- Workouts
let wWorkoutPhase = 'All';
const W_PHASES = ['Intro', 'Base', 'Build', 'Strength', 'Peak', 'Deload', 'Test'];
function wPhaseOf(name) {
  const m = /\(([^)]*)\)/.exec(name || '');
  const src = m ? m[1] : name || '';
  return W_PHASES.find(p => src.includes(p)) || 'Other';
}

function renderWorkoutsW(selId) {
  const workouts = Object.values(backup.workouts || {});
  const toolbar = `<button class="w-btn" data-action="import-share:workout">Import</button><button class="w-btn p" data-action="new-workout">+ New Workout</button>`;
  if (!workouts.length) return wLayout({ title: 'Workouts', toolbar, pane: '<p class="w-empty">No workouts yet.</p>' });
  const sessions = Object.values(backup.sessions || {}).sort((a, b) => a.date.localeCompare(b.date));
  const lastOf = new Map(); sessions.forEach(s => lastOf.set(s.workoutId, s.date));
  const sel = (selId && backup.workouts[selId]) || workouts.slice().sort((a, b) => (lastOf.get(b.id) || '').localeCompare(lastOf.get(a.id) || ''))[0];
  const phases = ['All', ...W_PHASES.filter(p => workouts.some(w => wPhaseOf(w.name) === p)), ...(workouts.some(w => wPhaseOf(w.name) === 'Other') ? ['Other'] : [])];
  if (!phases.includes(wWorkoutPhase)) wWorkoutPhase = 'All';
  let list = wSearch(`Search ${workouts.length} workouts`) + `<div class="w-chips">${phases.map(p => `<b class="${p === wWorkoutPhase ? 'on' : ''}" data-action="w-phase:${p}">${p}</b>`).join('')}</div>`;
  const shown = workouts.filter(w => wWorkoutPhase === 'All' || wPhaseOf(w.name) === wWorkoutPhase)
    .sort((a, b) => (lastOf.get(b.id) || '').localeCompare(lastOf.get(a.id) || '') || a.name.localeCompare(b.name));
  const recent = shown.filter(w => lastOf.has(w.id)), never = shown.filter(w => !lastOf.has(w.id));
  const row = w => `<div class="w-li ${w.id === sel.id ? 'on' : ''}" data-open="workout:${w.id}" data-q="${esc(w.name.toLowerCase())}"><span class="w-dot" style="background:${wColor(w.color)}"></span><div class="w-t"><b>${esc(w.name)}</b><small>${(w.exerciseIds || []).length} exercises${lastOf.has(w.id) ? ' · last ' + wFmt(lastOf.get(w.id)) : ''}</small></div></div>`;
  if (recent.length) list += `<div class="w-lh">Done before</div>` + recent.map(row).join('');
  if (never.length) list += `<div class="w-lh">Not done yet</div>` + never.map(row).join('');

  const hist = sessions.filter(s => s.workoutId === sel.id);
  const rows = (sel.exerciseIds || []).map(eid => {
    const ex = (backup.exercises || {})[eid];
    const h = wExerciseHistory(eid).filter(x => x.best);
    const last = h[h.length - 1];
    const best = h.length ? Math.max(...h.map(x => x.e1)) : null;
    return `<tr data-action="goto-exercise:${eid}" class="w-tap"><td>${esc(ex ? ex.name : '?')}</td><td>${wTargetText((sel.targets || {})[eid]) || '<span class="w-faint">-</span>'}</td>
      <td>${last ? `${last.best.w} kg × ${last.best.r}<small>${wFmt(last.date)}</small>` : '<span class="w-faint">never</span>'}</td>
      <td>${best ? `${Math.round(best * 10) / 10} kg` : '-'}</td><td>${wSpark(h.slice(-12).map(x => x.e1))}</td></tr>`;
  }).join('');
  const usedIn = [];
  Object.values(backup.plans || {}).forEach(pl => { if ((pl.itemOrder || []).some(it => it.type === 'workout' && it.id === sel.id)) usedIn.push(pl); });
  const pane = `<div class="w-hero"><span class="w-sq-big" style="background:${wColor(sel.color)}"></span><div class="w-grow"><div class="w-h1">${esc(sel.name)}</div>
      <div class="w-dim">${(sel.exerciseIds || []).length} exercises · ${hist.length ? `done ${hist.length}× · last on ${wFmt(hist[hist.length - 1].date, true)}` : 'not done yet'}</div></div>
      <button class="w-btn" data-action="detail-edit">Edit</button><button class="w-btn" data-action="workout-dup:${sel.id}">Duplicate</button><button class="w-btn p big" data-action="workout-start:${sel.id}">Start workout</button></div>
    <div class="w-card" style="margin-top:20px;padding:4px 16px 10px"><table class="w-tbl"><tr><th>Exercise</th><th>Target</th><th>Last time</th><th>Best (est. 1RM)</th><th>Trend</th></tr>${rows || '<tr><td colspan="5" class="w-dim">No exercises yet</td></tr>'}</table>
      <div style="padding-top:10px"><a class="w-link" data-action="detail-edit">+ Add exercises or set targets</a></div></div>
    <div class="w-two"><div><div class="w-lbl" style="margin-top:22px">History</div><div class="w-card w-list-card">${hist.length ? hist.slice().reverse().map(s => `<div class="w-row tap" data-open="day:${s.date}"><div class="w-grow"><b class="w-m">${wFmt(s.date, true)}</b><div class="w-dim">${(s.entries || []).length} exercises · ${(s.entries || []).reduce((a, e) => a + (e.sets || []).filter(x => x.reps).length, 0)} sets${s.rpe ? ` · RPE ${s.rpe}` : ''}</div></div><span class="w-chev">›</span></div>`).join('') : '<div class="w-dim" style="padding:12px 0">Not done yet.</div>'}</div></div>
      <div><div class="w-lbl" style="margin-top:22px">Used in plans</div><div class="w-card w-list-card">${usedIn.length ? usedIn.map(pl => `<div class="w-row tap" data-action="goto-plan:${pl.id}"><span class="w-grow">${esc(pl.name)}</span><span class="w-chev">›</span></div>`).join('') : '<div class="w-dim" style="padding:12px 0">Not in any plan.</div>'}</div></div></div>
    <div style="margin-top:22px"><button class="w-btn danger" data-action="workout-delete">Delete workout</button></div>`;
  return wLayout({ title: 'Workouts', toolbar, list, pane });
}

function wDuplicateWorkout(id) {
  const w = backup.workouts[id]; if (!w) return;
  const nid = newId();
  backup.workouts[nid] = { ...JSON.parse(JSON.stringify(w)), id: nid, name: `${w.name} (copy)` };
  saveAndPush();
  detailView = { type: 'workout', id: nid, editing: true };
  render();
}
function wDuplicatePlan(id) {
  const p = backup.plans[id]; if (!p) return;
  const nid = newId();
  backup.plans[nid] = { ...JSON.parse(JSON.stringify(p)), id: nid, name: `${p.name} (copy)` };
  saveAndPush();
  detailView = { type: 'plan', id: nid, editing: true };
  render();
}

// ---------------------------------------------------------------- Exercises
let wExSel = null;
const W_MUSCLES = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core', 'Full body', 'Cardio'];

function renderExercisesW() {
  const exercises = Object.values(backup.exercises || {}).sort((a, b) => a.name.localeCompare(b.name));
  const toolbar = `<button class="w-btn p" data-action="ex-new">+ New Exercise</button>`;
  if (!exercises.length) return wLayout({ title: 'Exercises', toolbar, pane: '<p class="w-empty">No exercises yet. Add one, then put it into a workout.</p>' });
  const histMap = new Map(exercises.map(e => [e.id, wExerciseHistory(e.id)]));
  if (!wExSel || !backup.exercises[wExSel]) wExSel = exercises.reduce((a, b) => histMap.get(b.id).length > histMap.get(a.id).length ? b : a).id;
  let list = wSearch(`Search ${exercises.length} exercises`);
  [...W_MUSCLES, null].forEach(mg => {
    const xs = exercises.filter(e => (e.muscle || null) === mg || (mg === null && e.muscle && !W_MUSCLES.includes(e.muscle)));
    if (!xs.length) return;
    list += `<div class="w-lh">${mg || 'No muscle group'}<span>${xs.length}</span></div>`;
    xs.forEach(e => {
      const h = histMap.get(e.id).filter(x => x.e1);
      const best = h.length ? Math.max(...h.map(x => x.e1)) : null;
      list += `<div class="w-li ${e.id === wExSel ? 'on' : ''}" data-action="ex-sel:${e.id}" data-q="${esc(e.name.toLowerCase())}"><div class="w-t"><b>${esc(e.name)}</b><small>${histMap.get(e.id).length} sessions${best ? ` · best ${Math.round(best * 10) / 10} kg` : ''}</small></div></div>`;
    });
  });
  const ex = backup.exercises[wExSel];
  const h = histMap.get(ex.id);
  const scored = h.filter(x => x.e1);
  const bestSet = scored.length ? scored.reduce((a, b) => b.e1 > a.e1 ? b : a) : null;
  const usedIn = Object.values(backup.workouts || {}).filter(w => (w.exerciseIds || []).includes(ex.id));
  const allSets = h.slice().reverse().map(x => `<tr><td>${wFmt(x.date, true)}</td><td class="w-dim">${esc(x.workoutName || '')}</td><td>${x.sets.map(s => `${s.w != null ? s.w : '-'}×${s.r}`).join('&nbsp;&nbsp; ')}</td></tr>`).join('');
  const pane = `<div class="w-hero"><div class="w-grow"><div class="w-dim">${esc(ex.muscle || 'No muscle group')}</div><div class="w-h1">${esc(ex.name)}</div></div>
      <button class="w-btn" data-action="ex-edit:${ex.id}">Edit</button><button class="w-btn danger" data-action="delete-exercise:${ex.id}">Delete</button></div>
    <div class="w-tiles" style="--n:4;margin-top:18px">
      <div class="w-tile"><small>Best set</small><b>${bestSet ? `${bestSet.best.w} <span>kg × ${bestSet.best.r}</span>` : '-'}</b></div>
      <div class="w-tile"><small>Estimated 1RM</small><b>${bestSet ? `${Math.round(bestSet.e1 * 10) / 10} <span>kg</span>` : '-'}</b></div>
      <div class="w-tile"><small>Sessions</small><b>${h.length}</b></div>
      <div class="w-tile"><small>Last done</small><b>${h.length ? wFmt(h[h.length - 1].date) : '-'}</b></div></div>
    <div class="w-card" style="margin-top:16px"><div class="w-lbl">Estimated 1RM over time</div>${wLineChart(scored.map(x => ({ ds: x.date, y: Math.round(x.e1 * 10) / 10 })), { height: 280, unit: ' kg', area: false })}</div>
    <div class="w-lbl" style="margin-top:22px">Every set</div><div class="w-card" style="padding:4px 16px">${allSets ? `<table class="w-tbl">${allSets}</table>` : '<div class="w-dim" style="padding:12px 0">Not logged yet.</div>'}</div>`;
  const insp = `<div class="w-card"><div class="w-lbl">Used in ${usedIn.length} workout${usedIn.length === 1 ? '' : 's'}</div>${usedIn.length ? usedIn.map(w => `<div class="w-row tap" data-action="goto-workout:${w.id}"><span class="w-dot" style="background:${wColor(w.color)}"></span><span class="w-grow">${esc(w.name)}</span><span class="w-chev">›</span></div>`).join('') : '<div class="w-dim">Not in any workout yet. Add it from a workout’s Edit page.</div>'}</div>`;
  return wLayout({ title: 'Exercises', toolbar, list, pane, insp });
}

function wExerciseModal(id) {
  const ex = id ? backup.exercises[id] : null;
  openDetailModal(`<h2>${ex ? 'Edit Exercise' : 'New Exercise'}</h2>
    <div class="field"><label>Name</label><input type="text" id="exName" value="${ex ? esc(ex.name) : ''}" placeholder="e.g. Cable Fly" /></div>
    <div class="field"><label>Muscle group (optional)</label><div class="w-seg wrap" id="exMuscle">${['', ...W_MUSCLES].map(m => `<b class="${(ex && ex.muscle || '') === m ? 'on' : ''}" data-m="${m}">${m || 'None'}</b>`).join('')}</div></div>
    <div class="modal-actions"><button class="btn secondary" id="exCancel">Cancel</button><button class="btn primary" id="exSave">${ex ? 'Save' : 'Add'}</button></div>`);
  let muscle = ex && ex.muscle || '';
  document.querySelectorAll('#exMuscle b').forEach(b => b.onclick = () => { document.querySelectorAll('#exMuscle b').forEach(x => x.classList.remove('on')); b.classList.add('on'); muscle = b.dataset.m; });
  document.getElementById('exCancel').onclick = closeDetailModal;
  const name = document.getElementById('exName'); name.focus();
  document.getElementById('exSave').onclick = () => {
    const n = name.value.trim();
    if (!n) { name.focus(); return; }
    if (!ex && Object.values(backup.exercises || {}).some(x => sameName(x.name, n))) { alert(`"${n}" already exists.`); return; }
    if (!backup.exercises) backup.exercises = {};
    const nid = ex ? ex.id : newId();
    backup.exercises[nid] = { ...(ex || {}), id: nid, name: n, muscle: muscle || null };
    if (!muscle) delete backup.exercises[nid].muscle;
    saveAndPush(); closeDetailModal(); wExSel = nid; render();
  };
}

// ---------------------------------------------------------------- Runs
function renderRunsW() {
  const runs = Object.values(backup.runs || {}).sort((a, b) => a.date.localeCompare(b.date));
  const toolbar = `<button class="w-btn p" data-action="add-run">+ Log Run</button>`;
  const tpls = Object.values(backup.runTemplates || {}).sort((a, b) => a.name.localeCompare(b.name));
  const tplHtml = `<div class="w-lbl">Run templates</div><div class="w-card w-list-card">${tpls.length ? tpls.map(t => `<div class="w-row"><span class="w-dot" style="background:${wColor(t.color || 'green')}"></span><span class="w-grow">${esc(t.name)}${t.goal ? `<small class="w-dim" style="display:block">${esc(t.goal)}</small>` : ''}</span><button class="w-icon-btn" data-action="delete-runtpl:${t.id}" title="Delete">${W_TRASH_IC}</button></div>`).join('') : '<div class="w-dim" style="padding:12px 0">No templates. Runs in plans use them.</div>'}</div>`;
  if (!runs.length) return wLayout({ title: 'Runs', toolbar, pane: '<p class="w-empty">No runs logged yet.</p>', insp: tplHtml });
  const today = localToday();
  const R = runs.map(r => ({ r, km: wNum(r.distance) || 0, pace: wPace(r.pace) }));
  const total = R.reduce((a, x) => a + x.km, 0);
  const month = R.filter(x => x.r.date.slice(0, 7) === today.slice(0, 7)).reduce((a, x) => a + x.km, 0);
  const paced = R.filter(x => x.pace && x.km);
  const avgPace = paced.length ? paced.reduce((a, x) => a + x.pace * x.km, 0) / paced.reduce((a, x) => a + x.km, 0) : null;
  const longest = R.reduce((a, x) => x.km > a.km ? x : a, R[0]);
  const fastest = paced.length ? paced.reduce((a, x) => x.pace < a.pace ? x : a) : null;
  // km per week, last 26 weeks at most
  const lastMon = dashMonday(today);
  let firstMon = dashMonday(runs[0].date);
  if (dayDiff(firstMon, lastMon) / 7 > 25) firstMon = dashAddDays(lastMon, -25 * 7);
  const nW = dayDiff(firstMon, lastMon) / 7 + 1;
  const wk = Array.from({ length: nW }, () => 0);
  R.forEach(x => { const i = Math.floor(dayDiff(firstMon, x.r.date) / 7); if (i >= 0 && i < nW) wk[i] += x.km; });
  const mx = Math.max(1, ...wk);
  const bars = wk.map((v, i) => { const ds = dashAddDays(firstMon, i * 7); const d = new Date(ds + 'T00:00:00'); return `<div class="w-wb" title="${wFmt(ds)}: ${+v.toFixed(1)} km"><em>${v ? +v.toFixed(1) : ''}</em><i class="${i === nW - 1 ? 'cur' : ''}" style="height:${(100 * v / mx).toFixed(0)}%"></i><span>${d.getDate() <= 7 ? d.toLocaleString('en', { month: 'short' }) : d.getDate()}</span></div>`; }).join('');
  const rows = R.slice().reverse().map(x => {
    const tpl = x.r.runTemplateId && (backup.runTemplates || {})[x.r.runTemplateId];
    const note = [...new Set([tpl ? tpl.name : '', x.r.structure || '', x.r.notes || ''].map(t => t.trim()).filter(Boolean))].join(' · ');
    return `<tr class="w-tap" data-action="edit-run:${x.r.id}"><td>${wFmt(x.r.date, true)}</td><td><b>${+x.km.toFixed(2)}</b> km</td><td>${x.pace ? wPaceStr(x.pace) + ' /km' : '-'}</td><td>${x.pace && x.km ? wPaceStr(x.pace * x.km) : '-'}</td><td class="w-dim">${esc(note)}</td></tr>`;
  }).join('');
  const pane = `<div class="w-tiles" style="--n:5">
      <div class="w-tile"><small>This month</small><b>${+month.toFixed(1)} <span>km</span></b></div>
      <div class="w-tile"><small>Total</small><b>${+total.toFixed(1)} <span>km · ${runs.length} runs</span></b></div>
      <div class="w-tile"><small>Average pace</small><b>${wPaceStr(avgPace)} <span>/km</span></b></div>
      <div class="w-tile"><small>Longest</small><b>${+longest.km.toFixed(2)} <span>km · ${wFmt(longest.r.date)}</span></b></div>
      <div class="w-tile"><small>Fastest pace</small><b>${fastest ? wPaceStr(fastest.pace) : '-'} <span>/km</span></b></div></div>
    <div class="w-card" style="margin-top:16px"><div class="w-lbl">Kilometres per week</div><div class="w-wbars">${bars}</div></div>
    <div class="w-lbl" style="margin-top:22px">All runs <span class="w-dim" style="text-transform:none;letter-spacing:0;font-weight:400">Click one to edit</span></div>
    <div class="w-card" style="padding:4px 16px"><table class="w-tbl"><tr><th>Date</th><th>Distance</th><th>Pace</th><th>Time</th><th>Notes</th></tr>${rows}</table></div>`;
  return wLayout({ title: 'Runs', toolbar, pane, insp: tplHtml });
}

// ---------------------------------------------------------------- Habits
function renderHabitsW() {
  const habits = wHabits().sort((a, b) => a.name.localeCompare(b.name));
  const toolbar = `<button class="w-btn p" data-action="new-habit">+ New Habit</button>`;
  if (!habits.length) return wLayout({ title: 'Habits', toolbar, pane: '<p class="w-empty">No habits yet.</p>' });
  const today = localToday();
  const now = new Date();
  if (habitsYear == null) { habitsYear = now.getFullYear(); habitsMonth = now.getMonth(); }
  const y = habitsYear, m = habitsMonth;
  const nDays = new Date(y, m + 1, 0).getDate();
  const dateOf = d => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const logDates = wLogDatesByHabit();
  const head = Array.from({ length: nDays }, (_, i) => { const ds = dateOf(i + 1); const dw = (new Date(ds + 'T00:00:00').getDay() + 6) % 7; return `<div class="w-hd ${ds === today ? 't' : ''}"><small>${'MTWTFSS'[dw]}</small><span>${i + 1}</span></div>`; }).join('');
  const rows = habits.map(h => {
    const ld = logDates.get(h.id);
    const cells = Array.from({ length: nDays }, (_, i) => {
      const ds = dateOf(i + 1);
      const done = ld.includes(ds);
      let st;
      if (done) st = 'done';
      else if (isHabitRestDay(h, ds, ld)) st = 'rest';
      else if (ds > today) st = 'fut';
      else if (isHabitDueOn(h, ds, ld)) st = ds < today ? 'miss' : '';
      else st = 'nd';
      return `<div class="w-hc">${ds <= today ? wCirc(st, dashWeekColor(ds), `data-action="toggle-habit-date:${h.id}|${ds}" title="${wFmt(ds)}"`) : wCirc(st, dashWeekColor(ds))}</div>`;
    }).join('');
    const cons = habitConsistencyScore(h);
    return `<div class="w-hn" data-action="open-habit:${h.id}"><b>${esc(h.name)}</b><small>${esc(wHabitMeta(h))}</small></div>${cells}<div class="w-hs2">${wRing(cons, 'var(--habit)', 32, 4.5)}<div><b>${cons}%</b><small>60 days</small></div></div>`;
  }).join('');
  // tiles
  const dueToday = habits.filter(h => isHabitDueOn(h, today, logDates.get(h.id)));
  const doneToday = dueToday.filter(h => logDates.get(h.id).includes(today)).length;
  const avg = (from, to) => { const fs = []; for (let ds = from; ds <= to; ds = dashAddDays(ds, 1)) { const f = dashDayFraction(habits, logDates, ds); if (f != null) fs.push(f); } return fs.length ? Math.round(100 * fs.reduce((a, b) => a + b, 0) / fs.length) : 0; };
  const weekPct = avg(dashMonday(today), today);
  const monthPct = avg(today.slice(0, 8) + '01', today);
  const stats = habits.map(h => ({ h, s: habitAllTime(h, logDates.get(h.id), today) })).filter(x => x.s);
  const bestNow = stats.length ? stats.reduce((a, b) => b.s.current > a.s.current ? b : a) : null;
  const unit = (n, iv) => iv > 1 ? `${n}× on time` : `${n} day${n === 1 ? '' : 's'}`;
  // heatmap: up to 30 weeks back, from the first ever log
  const allDates = [].concat(...[...logDates.values()]).sort();
  let hm = '';
  if (allDates.length) {
    let start = dashMonday(allDates[0]); const minStart = dashAddDays(dashMonday(today), -29 * 7);
    if (start < minStart) start = minStart;
    for (let w = start; w <= today; w = dashAddDays(w, 7)) {
      let col = '';
      for (let i = 0; i < 7; i++) {
        const ds = dashAddDays(w, i);
        if (ds > today) { col += '<i class="e"></i>'; continue; }
        const f = dashDayFraction(habits, logDates, ds);
        const lv = f == null || f === 0 ? 0 : f < 0.4 ? 1 : f < 0.7 ? 2 : f < 1 ? 3 : 4;
        col += `<i class="l${lv}" title="${wFmt(ds)}: ${f == null ? '-' : Math.round(f * 100) + '%'}"></i>`;
      }
      hm += `<div class="w-hw">${col}</div>`;
    }
  }
  const monthLabel = new Date(y, m, 1).toLocaleString('en', { month: 'short', year: 'numeric' });
  const pane = `<div class="w-tiles" style="--n:4">
      <div class="w-tile"><small>Today</small><b>${doneToday} <span>of ${dueToday.length}</span></b></div>
      <div class="w-tile"><small>This week</small><b>${weekPct}%</b></div>
      <div class="w-tile"><small>${now.toLocaleString('en', { month: 'long' })}</small><b>${monthPct}%</b></div>
      <div class="w-tile"><small>Longest streak going</small><b>${bestNow && bestNow.s.current ? `${bestNow.s.current} <span>${bestNow.s.interval > 1 ? '× on time' : 'days'} · ${esc(bestNow.h.name)}</span>` : '-'}</b></div></div>
    <div class="w-card" style="margin-top:16px"><div class="w-hgrid" style="--d:${nDays}"><div class="w-hn w-hnav"><button class="w-btn icon" data-action="hab-prev">‹</button><b>${monthLabel}</b><button class="w-btn icon" data-action="hab-next">›</button></div>${head}<div></div>${rows}</div>
      <div class="w-dim" style="margin-top:10px">Click a circle to tick or untick that day. Click a habit's name to edit it.</div></div>
    <div class="w-two w-two-auto"><div class="w-card"><div class="w-lbl">Every day since you started <span class="w-dim" style="text-transform:none;letter-spacing:0;font-weight:400">darker = more habits done</span></div><div class="w-hm">${hm}</div></div>
      <div class="w-card"><div class="w-lbl">Streaks</div><table class="w-tbl compact"><tr><th></th><th>Current</th><th>Longest</th><th>Total</th></tr>${habits.map(h => { const s = habitAllTime(h, logDates.get(h.id), today); return `<tr><td>${esc(h.name)}</td><td>${s ? `<b class="${s.current && s.current === s.longest ? 'w-acc' : ''}">${unit(s.current, s.interval)}</b>` : '-'}</td><td class="w-dim">${s ? unit(s.longest, s.interval) : '-'}</td><td class="w-dim">${s ? s.total + '×' : '-'}</td></tr>`; }).join('')}</table></div></div>`;
  const insp = `<div><div class="w-lbl">Today · ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</div><div class="w-card w-list-card">${habits.map(h => { const done = logDates.get(h.id).includes(today); const due = isHabitDueOn(h, today, logDates.get(h.id)); const rest = isHabitRestDay(h, today, logDates.get(h.id)); return `<div class="w-row tap" data-action="toggle-habit:${h.id}">${wCirc(done ? 'done' : rest ? 'rest' : due ? '' : 'nd', dashWeekColor(today))}<span class="w-grow">${esc(h.name)}${rest ? '<small class="w-dim" style="display:block">Rest day · weekly target reached</small>' : !due && !done ? '<small class="w-dim" style="display:block">Not due today</small>' : ''}</span></div>`; }).join('')}</div></div>
    <div class="w-card"><div class="w-lbl">Forgot a day?</div><div class="w-dim">Use ‹ › above the grid to go to that month, then click the circle.</div></div>`;
  return wLayout({ title: 'Habits', toolbar: `<button class="w-btn" data-action="hab-today">This month</button>${toolbar}`, pane, insp });
}

// ---------------------------------------------------------------- Food
let wFoodWeek = 0; // 0 = this week at the top; -1 = one week further back, ...
const W_KCAL_KEY = 'compound_kcal_target';
const W_CALC_KEY = 'compound_calc_inputs';
const W_GOAL_KEY = 'compound_goal_weight';

function wLatestWeight() { return Object.values(backup.weightEntries || {}).sort((a, b) => b.date.localeCompare(a.date))[0] || null; }
function wCalc(weightKg) {
  const c = Object.assign({ sex: 'male', age: 25, height: 177, activity: 1.55 }, wLS(W_CALC_KEY, {}));
  const w = weightKg != null ? weightKg : (c.weight || null);
  if (!w || !c.age || !c.height) return { c, w, bmr: null, tdee: null };
  const bmr = c.sex === 'male' ? (10 * w + 6.25 * c.height - 5 * c.age + 5) : (10 * w + 6.25 * c.height - 5 * c.age - 161);
  return { c, w, bmr, tdee: bmr * c.activity };
}

function renderFoodW() {
  const notes = Object.values(backup.foodNotes || {});
  const byDate = {};
  notes.forEach(n => { (byDate[n.date] = byDate[n.date] || []).push(n); });
  const today = localToday();
  const top = dashAddDays(dashMonday(today), wFoodWeek * 7);
  const week = (mon) => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const ds = dashAddDays(mon, i);
      const ns = byDate[ds] || [];
      const kcal = ns.reduce((a, n) => a + (n.calories || 0), 0), prot = ns.reduce((a, n) => a + (n.protein || 0), 0);
      const inner = ns.map(n => { const mac = [n.calories != null ? `${n.calories} kcal` : '', n.protein != null ? `${n.protein} g protein` : ''].filter(Boolean).join(' · '); return `<div class="w-fe w-tap" data-action="food-edit:${n.id}">${esc(n.text)}${mac ? `<small>${mac}</small>` : ''}</div>`; }).join('');
      return `<div class="w-fd ${ds === today ? 't' : ''} ${ds > today ? 'fut' : ''}"><div class="w-fdh"><b>${new Date(ds + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</b>${ds === today ? '<span class="w-pill red">Today</span>' : ''}${kcal ? `<span class="w-dim">${kcal} kcal${prot ? ` · ${prot} g` : ''}</span>` : ''}</div>${inner}${ds <= today ? `<div class="w-fadd" data-action="food-add-on:${ds}">+ Add</div>` : ''}</div>`;
    }).join('');
    const end = dashAddDays(mon, 6);
    const label = mon === dashMonday(today) ? 'This week' : mon === dashAddDays(dashMonday(today), -7) ? 'Last week' : `${wFmt(mon)} - ${wFmt(end)}`;
    return `<div class="w-lbl" style="margin-top:18px">${label}</div><div class="w-fweek">${days}</div>`;
  };
  const weeks = [0, -1, -2, -3].map(k => week(dashAddDays(top, k * 7))).join('');
  const mode = AI.getFoodMode();
  const quick = `<div class="w-qbar"><input id="fqText" class="w-grow" placeholder="What did you eat? e.g. Skyr with oats and banana" /><input type="date" id="fqDate" value="${today}" />${mode !== 'text' ? '<label class="w-unit"><input type="number" id="fqKcal" placeholder="kcal" /><span>kcal</span></label><label class="w-unit"><input type="number" id="fqProt" placeholder="protein" /><span>g protein</span></label>' : ''}<input type="hidden" id="fqCarbs" /><input type="hidden" id="fqFat" /><button class="w-btn p" data-action="food-quick">Add</button></div>
    <div class="w-dim w-ai-line" id="fqAiOut">${wFoodAIOn() ? `kcal and macros are estimated automatically when you add food. Leave the numbers empty.` : `Want kcal guessed automatically? Turn on AI estimates for this browser: <a class="w-link" data-open="tab:settings">Settings → Food macros</a>`}</div>`;
  const target = wLS(W_KCAL_KEY, null);
  const lw = wLatestWeight();
  const todays = byDate[today] || [];
  const kToday = todays.reduce((a, n) => a + (n.calories || 0), 0), pToday = todays.reduce((a, n) => a + (n.protein || 0), 0);
  const pTarget = lw ? Math.round(lw.weightKg * 1.8) : null;
  const results = notes.slice().sort((a, b) => b.date.localeCompare(a.date)).map(n => `<div class="w-row tap w-only-search" hidden data-q="${esc(n.text.toLowerCase())}" data-action="food-edit:${n.id}"><span class="w-grow"><small class="w-dim" style="display:block">${wFmt(n.date, true)}</small>${esc(n.text)}</span></div>`).join('');
  const macroCards = mode === 'text' ? '' : `<div class="w-card"><div class="w-lbl">Today's calories <a data-open="tab:calculator">${target ? 'Change' : 'Set target'}</a></div>${target ? `<div class="w-big">${kToday.toLocaleString('en')} <small>of ${target.toLocaleString('en')} kcal</small></div><div class="w-bar" style="margin-top:10px"><i style="width:${Math.min(100, 100 * kToday / target)}%"></i></div><div class="w-dim" style="margin-top:6px">${kToday ? `${Math.max(0, target - kToday).toLocaleString('en')} kcal left` : 'Add kcal to an entry to fill this bar.'}</div>` : '<div class="w-dim">Pick a daily target in the Calculator and it shows up here.</div>'}</div>
    <div class="w-card"><div class="w-lbl">Today's protein</div>${pTarget ? `<div class="w-big">${pToday} <small>of ~${pTarget} g</small></div><div class="w-bar" style="margin-top:10px"><i style="width:${Math.min(100, 100 * pToday / pTarget)}%"></i></div><div class="w-dim" style="margin-top:6px">About 1.8 g per kg at ${lw.weightKg} kg</div>` : '<div class="w-dim">Log your weight to get a protein target.</div>'}</div>`;
  const insp = `${macroCards}
    <div class="w-card"><div class="w-lbl">How you track food <a data-open="tab:settings">Change</a></div><div class="w-dim">${esc(AI.FOOD_MODES[mode])}${mode === 'ai' && AI.aiReady() ? ` (${esc(AI.aiLabel())})` : ''}</div></div>
    <div class="w-card"><div class="w-lbl">Search all ${notes.length} entries</div>${wSearch('e.g. Müsli')}<div class="w-results">${results}</div></div>`;
  const toolbar = `<button class="w-btn icon" data-action="food-week:-1" title="Older">‹</button><button class="w-btn" data-action="food-week:0">This week</button><button class="w-btn icon" data-action="food-week:1" title="Newer">›</button>`;
  return wLayout({ title: 'Food', toolbar, pane: quick + weeks, insp });
}

function wQuickFood(dateOverride) {
  const text = document.getElementById('fqText').value.trim();
  if (!text) { document.getElementById('fqText').focus(); return; }
  const num = id => { const el = document.getElementById(id); const v = el ? el.value : ''; return v === '' ? null : Number(v); };
  if (!backup.foodNotes) backup.foodNotes = {};
  const date = dateOverride || document.getElementById('fqDate').value || localToday();
  const add = { calories: num('fqKcal'), protein: num('fqProt'), carbs: num('fqCarbs'), fat: num('fqFat') };
  // one note per day, same as the phone: append a line to that day's note and add the numbers up
  const ex = Object.values(backup.foodNotes).find(n => n.date === date);
  const typed = Object.values(add).some(v => v != null);
  let note;
  if (ex) {
    ex.text = [String(ex.text || '').trim(), text].filter(Boolean).join('\n');
    Object.keys(add).forEach(k => { if (add[k] != null) ex[k] = (Number(ex[k]) || 0) + add[k]; });
    note = ex;
  } else {
    const id = newId();
    note = backup.foodNotes[id] = { id, date, text, ...add };
  }
  // AI on and the numbers were typed: they count as this line's estimate
  if (typed && wFoodAIOn() && !note.macrosManual) {
    note.aiLines = { ...(note.aiLines || {}), [text]: { calories: add.calories || 0, protein: add.protein || 0, carbs: add.carbs || 0, fat: add.fat || 0 } };
  }
  saveAndPush(); render();
  if (wFoodAIOn() && wFoodNeedsEstimate(note)) wFoodAuto(note.id);
  else wToast(ex ? 'Added to that day\'s note' : 'Added');
}

/* ---- Automatic AI macros, same rules as the phone (www/js/data/foodAI.js): each line of a day's
 * note is estimated once and cached in note.aiLines; the day's numbers are the sum of its lines.
 * Numbers typed in the note's edit form set macrosManual and the AI leaves that day alone. */
const wFoodLines = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
const W_MAC = ['calories', 'protein', 'carbs', 'fat'];
function wFoodAIOn() { return AI.getFoodMode() === 'ai' && AI.aiReady(); }
function wFoodNeedsEstimate(n) {
  if (!n || n.macrosManual) return false;
  if (!n.aiLines && W_MAC.some(k => n[k] != null)) return false;
  return wFoodLines(n.text).some(l => !(n.aiLines || {})[l]);
}
function wFoodGoal() { return Number(wLS(W_KCAL_KEY, null)) || Number(AI.getAISettings().kcalGoal) || 0; }
const wFoodInflight = new Map();
function wFoodAuto(id, quiet = false) {
  if (wFoodInflight.has(id)) return wFoodInflight.get(id);
  const p = (async () => {
    const n = (backup.foodNotes || {})[id];
    if (!wFoodAIOn() || !wFoodNeedsEstimate(n)) return null;
    if (!quiet) wToast('Estimating…');
    const cache = { ...(n.aiLines || {}) };
    const missing = [...new Set(wFoodLines(n.text).filter(l => !cache[l]))];
    const items = await AI.estimateItems(missing);
    const added = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    missing.forEach((l, i) => { cache[l] = items[i]; W_MAC.forEach(k => { added[k] += items[i][k] || 0; }); });
    const now = (backup.foodNotes || {})[id];
    if (!now || now.macrosManual) return null;
    const keep = {}; const tot = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    wFoodLines(now.text).forEach(l => { if (cache[l]) { keep[l] = cache[l]; W_MAC.forEach(k => { tot[k] += cache[l][k] || 0; }); } });
    backup.foodNotes[id] = { ...now, aiLines: keep, ...tot };
    saveAndPush(); render();
    if (!quiet) {
      const goal = wFoodGoal(), isToday = now.date === localToday();
      let msg = `+${added.calories} kcal · ${tot.calories} kcal ${isToday ? 'today' : 'that day'}`;
      if (goal && isToday) msg += tot.calories <= goal ? ` · ${goal - tot.calories} left` : ` · ${tot.calories - goal} over`;
      wToast(msg);
    }
    return { added, tot };
  })().catch(e => { if (!quiet) wToast(`AI estimate failed: ${e.message}`); throw e; }).finally(() => wFoodInflight.delete(id));
  wFoodInflight.set(id, p);
  return p;
}
/** Older notes without numbers: one at a time, a few seconds apart (free API limits). */
let wFoodBackfilling = false;
async function wFoodBackfill() {
  if (wFoodBackfilling || !backup || !wFoodAIOn()) return;
  const todo = Object.values(backup.foodNotes || {}).filter(wFoodNeedsEstimate).sort((a, b) => b.date.localeCompare(a.date));
  if (!todo.length) return;
  wFoodBackfilling = true; let n = 0;
  for (const note of todo) {
    try { if (await wFoodAuto(note.id, true)) n++; }
    catch (e) { if (/rate limit|quota|api key|rejected|reach the AI/i.test(e.message || '')) break; }
    await new Promise(r => setTimeout(r, 5000));
  }
  wFoodBackfilling = false;
  if (n) wToast(`AI added macros to ${n} food note${n === 1 ? '' : 's'}`);
}

// ---------------------------------------------------------------- Journal (bin)
const W_TRASH_DAYS = 30;
function wPurgeJournalTrash() {
  const t = backup.journalTrash || {};
  const cutoff = Date.now() - W_TRASH_DAYS * 86400000;
  let changed = false;
  Object.keys(t).forEach(id => { if (!t[id].deletedAt || Date.parse(t[id].deletedAt) < cutoff) { delete t[id]; changed = true; } });
  return changed;
}
function wTrashJournalEntry(id) {
  const e = (backup.journalEntries || {})[id];
  if (!e) return;
  if (!backup.journalTrash) backup.journalTrash = {};
  backup.journalTrash[id] = { ...e, deletedAt: new Date().toISOString() };
  delete backup.journalEntries[id];
  journalSel = null; journalDraftDate = null;
  const next = journalSortedEntries()[0];
  if (next) journalSel = next.id; else journalDraftDate = localToday();
  saveAndPush(); render();
  wToast('Moved to Recently Deleted', 'Undo', () => wRestoreJournalEntry(id));
}
function wRestoreJournalEntry(id) {
  const e = (backup.journalTrash || {})[id];
  if (!e) return;
  const { deletedAt, ...entry } = e;
  if (!backup.journalEntries) backup.journalEntries = {};
  backup.journalEntries[id] = entry;
  delete backup.journalTrash[id];
  journalView = null; journalSel = id; journalDraftDate = null;
  saveAndPush(); render();
  wToast('Entry restored');
}
async function wDeleteForever(id) {
  const e = (backup.journalTrash || {})[id];
  if (!e) return;
  const ok = await confirmDelete(`Delete the entry from ${fmtDate(e.date)} for good? This one can't be undone.`);
  if (!ok) return;
  delete backup.journalTrash[id];
  saveAndPush(); render();
}
async function wEmptyTrash() {
  const n = Object.keys(backup.journalTrash || {}).length;
  if (!n) return;
  const ok = await confirmDelete(`Delete ${n} entr${n === 1 ? 'y' : 'ies'} for good? This can't be undone.`);
  if (!ok) return;
  backup.journalTrash = {};
  saveAndPush(); render();
}
function wJournalTrashPage() {
  const t = Object.values(backup.journalTrash || {}).sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
  const daysLeft = e => Math.max(0, W_TRASH_DAYS - Math.floor((Date.now() - Date.parse(e.deletedAt)) / 86400000));
  return `<div class="journal-page">
    <div class="w-hero" style="margin-bottom:22px"><div class="w-grow"><h1 class="journal-title">Recently Deleted</h1><div class="w-dim">Deleted entries stay here for ${W_TRASH_DAYS} days, then they're gone for good.</div></div>${t.length ? '<button class="w-btn" data-action="journal-empty-trash">Empty</button>' : ''}</div>
    ${t.length ? `<div class="w-card w-list-card">${t.map(e => `<div class="w-row"><div class="w-grow"><b class="w-m">${esc(journalLongDate(e.date))}</b><div class="w-dim w-clamp1">${esc(e.text.replace(/\s+/g, ' ').slice(0, 140))}</div><small class="w-dim">Deleted ${wFmt(e.deletedAt.slice(0, 10))} · ${daysLeft(e)} days left</small></div><button class="w-btn p" data-action="journal-restore:${e.id}">Restore</button><button class="w-btn danger" data-action="journal-forever:${e.id}">Delete now</button></div>`).join('')}</div>` : '<p class="w-empty">Nothing here. Deleted entries will show up here.</p>'}
  </div>`;
}

// ---------------------------------------------------------------- Weight
let wWeightRange = 'All';
function renderWeightW() {
  const entries = Object.values(backup.weightEntries || {}).sort((a, b) => a.date.localeCompare(b.date));
  const toolbar = `<button class="w-btn p" data-action="add-weight">+ Log Weight</button>`;
  const today = localToday();
  const goal = wLS(W_GOAL_KEY, null);
  const logCard = `<div class="w-card"><div class="w-lbl">Log weight</div><div class="w-lw"><input type="number" step="0.1" id="wqVal" placeholder="${entries.length ? entries[entries.length - 1].weightKg : 'kg'}" /><span class="w-dim">kg</span><button class="w-btn p" data-action="weight-quick">Log</button></div><div class="w-dim" style="margin-top:8px">For today, ${wFmt(today)}. Use + Log Weight for another date.</div></div>`;
  const goalCard = `<div class="w-card"><div class="w-lbl">Goal weight</div>${goal ? `<div class="w-big">${goal} <small>kg</small></div>${entries.length ? `<div class="w-dim">${Math.abs(+(entries[entries.length - 1].weightKg - goal).toFixed(1))} kg to go</div>` : ''}` : '<div class="w-dim">No goal set.</div>'}<div class="w-lw" style="margin-top:10px"><input type="number" step="0.5" id="wgGoal" placeholder="e.g. 80" value="${goal || ''}" /><button class="w-btn" data-action="weight-goal">${goal ? 'Update' : 'Set'}</button></div><div class="w-dim" style="margin-top:6px">Saved on this computer only.</div></div>`;
  if (!entries.length) return wLayout({ title: 'Weight', toolbar, pane: '<p class="w-empty">No weight logged yet.</p>', insp: logCard + goalCard });
  const ranges = { W: 7, M: 31, '6M': 183, Y: 366, All: 100000 };
  const from = dashAddDays(today, -ranges[wWeightRange]);
  const shown = entries.filter(e => e.date >= from);
  const latest = entries[entries.length - 1];
  const base = shown.length ? shown : [latest];
  const avg = base.reduce((a, e) => a + e.weightKg, 0) / base.length;
  const ch = base.length > 1 ? +(base[base.length - 1].weightKg - base[0].weightKg).toFixed(2) : null;
  const since = dayDiff(latest.date, today);
  const chron = entries.slice();
  const rows = chron.slice().reverse().map(e => { const i = chron.indexOf(e); const d = i > 0 ? +(e.weightKg - chron[i - 1].weightKg).toFixed(2) : null; return `<div class="w-row tap" data-action="edit-weight:${e.id}"><b class="w-m w-grow">${e.weightKg} kg</b>${d != null ? `<span class="${d < 0 ? 'w-green' : d > 0 ? 'w-orange' : 'w-dim'}">${d > 0 ? '+' : ''}${d}</span>` : ''}<span class="w-dim" style="width:110px;text-align:right">${wFmt(e.date, true)}</span></div>`; }).join('');
  const k = wCalc(latest.weightKg);
  const tgt = wLS(W_KCAL_KEY, null);
  const kc = k.tdee ? [['Maintenance', k.tdee, 'stay the same'], ['Mild deficit', k.tdee - 275, '-0.25 kg / week'], ['Deficit', k.tdee - 550, '-0.5 kg / week'], ['Mild surplus', k.tdee + 275, '+0.25 kg / week']]
    .map(([n, v, s]) => `<div class="${tgt === Math.round(v) ? 'on' : ''}"><small>${n}</small><b>${Math.round(v).toLocaleString('en')}</b><em>${s}</em></div>`).join('') : '';
  const pane = `<div class="w-tiles" style="--n:4">
      <div class="w-tile"><small>Latest · ${wFmt(latest.date)}</small><b>${latest.weightKg} <span>kg</span></b></div>
      <div class="w-tile"><small>Change (${wWeightRange === 'All' ? 'all time' : wWeightRange})</small><b class="${ch < 0 ? 'w-green' : ch > 0 ? 'w-orange' : ''}">${ch == null ? '-' : `${ch > 0 ? '+' : ''}${ch}`} <span>kg</span></b></div>
      <div class="w-tile"><small>Average</small><b>${avg.toFixed(1)} <span>kg</span></b></div>
      ${since > 7 ? `<div class="w-tile warn"><small>Reminder</small><b class="w-m" style="font-size:18px;margin-top:6px">Nothing logged for ${since} days</b></div>` : `<div class="w-tile"><small>Entries</small><b>${entries.length}</b></div>`}</div>
    <div class="w-card" style="margin-top:16px"><div class="w-lbl">Weight <div class="w-seg">${Object.keys(ranges).map(r => `<b class="${r === wWeightRange ? 'on' : ''}" data-action="weight-range:${r}">${r}</b>`).join('')}</div></div>
      ${shown.length >= 2 ? wLineChart(shown.map(e => ({ ds: e.date, y: e.weightKg })), { height: 340, unit: ' kg', goal }) : `<p class="w-empty">Nothing in this range. Last entry: ${latest.weightKg} kg on ${wFmt(latest.date, true)}.</p>`}</div>
    <div class="w-two"><div><div class="w-lbl" style="margin-top:22px">All entries</div><div class="w-card w-list-card">${rows}</div></div>
      <div><div class="w-lbl" style="margin-top:22px">Calories at ${latest.weightKg} kg <a data-open="tab:calculator">Open calculator</a></div><div class="w-card">${kc ? `<div class="w-kc">${kc}</div><div class="w-dim" style="margin-top:12px">From the calculator's settings. ${tgt ? `Your daily target is ${tgt.toLocaleString('en')} kcal.` : 'Pick one as your daily target in the calculator.'}</div>` : '<div class="w-dim">Fill in the calculator once to see this.</div>'}</div></div></div>`;
  return wLayout({ title: 'Weight', toolbar, pane, insp: logCard + goalCard });
}

// ---------------------------------------------------------------- Calculator
function renderCalculatorW() {
  const lw = wLatestWeight();
  const k = wCalc(lw ? lw.weightKg : null);
  const c = k.c;
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([val, l]) => `<option value="${val}" ${String(val) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const inputs = `<div class="w-card w-calc-in"><div class="w-lbl">About you</div>
    <div class="w-fr"><span>Sex</span>${sel('calcSex', [['male', 'Male'], ['female', 'Female']], c.sex)}</div>
    <div class="w-fr"><span>Age</span><input type="number" id="calcAge" value="${c.age}" /></div>
    <div class="w-fr"><span>Height (cm)</span><input type="number" id="calcHeight" value="${c.height}" /></div>
    <div class="w-fr"><span>Weight (kg)</span>${lw ? `<span><b>${lw.weightKg}</b> <small class="w-dim">last log, ${wFmt(lw.date)}</small></span><input type="hidden" id="calcWeight" value="${lw.weightKg}" />` : `<input type="number" step="0.1" id="calcWeight" value="${c.weight || ''}" />`}</div>
    <div class="w-fr"><span>Activity</span>${sel('calcActivity', [[1.2, 'Little or no exercise'], [1.375, 'Light, 1-3 days/week'], [1.55, 'Moderate, 3-5 days/week'], [1.725, 'Active, 6-7 days/week'], [1.9, 'Physical job + training']], c.activity)}</div>
    <div class="w-dim" style="margin-top:10px">Mifflin-St Jeor formula: a rough starting point, not medical advice. Adjust once you see how your weight responds over a few weeks.</div></div>`;
  return wLayout({ title: 'Calorie Calculator', pane: `<div class="w-calc">${inputs}<div id="calcResults"></div></div>` });
}
function wireCalculatorW() {
  const ids = ['calcSex', 'calcAge', 'calcHeight', 'calcWeight', 'calcActivity'];
  const box = document.getElementById('calcResults');
  if (!box) return;
  function recompute() {
    const [sex, age, height, weight, activity] = ids.map(i => document.getElementById(i).value);
    const prev = wLS(W_CALC_KEY, {});
    wSetLS(W_CALC_KEY, { ...prev, sex, age: +age, height: +height, activity: +activity, ...(document.getElementById('calcWeight').type === 'number' ? { weight: +weight } : {}) });
    const k = wCalc(+weight || null);
    if (!k.tdee) { box.innerHTML = '<p class="w-empty">Fill in your details to see results.</p>'; return; }
    const tgt = wLS(W_KCAL_KEY, null);
    const opts = [['BMR', k.bmr, 'at complete rest', null], ['Maintenance', k.tdee, 'stay the same', 0], ['Mild deficit', k.tdee - 275, '-0.25 kg / week', -0.25], ['Deficit', k.tdee - 550, '-0.5 kg / week', -0.5], ['Mild surplus', k.tdee + 275, '+0.25 kg / week', 0.25]];
    const tiles = opts.map(([n, v, s, rate]) => `<div class="w-gc ${tgt === Math.round(v) ? 'on' : ''}"><small>${n}</small><b>${Math.round(v).toLocaleString('en')}</b><span>kcal / day</span><em>${s}</em>${rate != null ? `<button class="w-btn ${tgt === Math.round(v) ? 'p' : ''}" data-kcal="${Math.round(v)}">${tgt === Math.round(v) ? 'Your target' : 'Use as target'}</button>` : ''}</div>`).join('');
    // 16-week projection
    const W = Math.max(500, (box.clientWidth || 1200) - 34), H = 280, L = 14, R = 70, T = 14, B = 28, w0 = k.w;
    const lines = opts.filter(o => o[3] != null).map(o => ({ n: o[0], rate: o[3], col: o[3] === 0 ? '#8e8e93' : o[3] < -0.3 ? 'var(--green)' : o[3] < 0 ? 'var(--habit)' : '#ff9f0a' }));
    const lo = w0 - 9, hi = w0 + 5;
    const X = i => L + i * (W - L - R) / 16, Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    const svg = `<svg class="w-chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${lines.map(l => `<polyline points="${Array.from({ length: 17 }, (_, i) => `${X(i).toFixed(0)},${Y(w0 + l.rate * i).toFixed(0)}`).join(' ')}" fill="none" stroke="${l.col}" stroke-width="2.5" /><text x="${X(16) + 8}" y="${Y(w0 + l.rate * 16) + 4}" class="w-gt" style="fill:${l.col}">${(w0 + l.rate * 16).toFixed(1)}</text>`).join('')}${Array.from({ length: 9 }, (_, j) => `<text x="${X(j * 2)}" y="${H - 6}" class="w-gt" text-anchor="${j ? 'middle' : 'start'}">${j ? `+${j * 2} wk` : 'Now'}</text>`).join('')}</svg>`;
    box.innerHTML = `<div class="w-gcs">${tiles}</div><div class="w-card" style="margin-top:16px"><div class="w-lbl">Your weight after 16 weeks at each level <span class="w-dim" style="text-transform:none;letter-spacing:0;font-weight:400">rough estimate, real life is noisier</span></div>${svg}
      <div class="w-legend">${lines.map(l => `<span><i style="background:${l.col}"></i>${l.n}</span>`).join('')}</div></div>
      <div class="w-dim" style="margin-top:14px">Your target shows up on the Food page. It's saved on this computer only.</div>`;
    box.querySelectorAll('[data-kcal]').forEach(b => b.onclick = () => { wSetLS(W_KCAL_KEY, +b.dataset.kcal); recompute(); wToast(`Daily target set to ${(+b.dataset.kcal).toLocaleString('en')} kcal`); });
  }
  ids.forEach(i => { const el = document.getElementById(i); el.addEventListener('input', recompute); el.addEventListener('change', recompute); });
  recompute();
}

// ---------------------------------------------------------------- wiring
const W_SECTION_TYPE = { programs: 'program', plans: 'plan', workouts: 'workout' };
const W_TYPE_SECTION = { program: 'programs', plan: 'plans', workout: 'workouts' };

/** Section with a selectable item: keep a (non-editing) detailView for the selected item so the
 *  existing Edit / Delete / Restart wiring (wireDetailView) works on the new layout too. */
function wEnsureSelection() {
  if (detailView) return;
  const type = W_SECTION_TYPE[activeSection];
  if (!type) return;
  let id = null;
  if (type === 'program') { const ps = Object.values(backup.programs || {}); id = getCurrentProgramId() || (ps[0] && ps[0].id); }
  if (type === 'plan') {
    const cur = backup.programs && backup.programs[getCurrentProgramId()];
    const ci = cur ? currentWeekIndex(cur) : null;
    id = (ci != null && cur.weeks[ci] && backup.plans[cur.weeks[ci].planId]) ? cur.weeks[ci].planId : (Object.keys(backup.plans || {})[0] || null);
  }
  if (type === 'workout') {
    const last = Object.values(backup.sessions || {}).filter(s => backup.workouts[s.workoutId]).sort((a, b) => b.date.localeCompare(a.date))[0];
    id = last ? last.workoutId : (Object.keys(backup.workouts || {})[0] || null);
  }
  if (id) detailView = { type, id, editing: false };
}

function wHandleAction(kind, id) {
  if (kind === 'cal-sel') { wCalSel = id; render(); return true; }
  if (kind === 'goto-journal') { navigateToSection('journal'); journalView = null; journalSel = id; journalDraftDate = null; render(); return true; }
  if (kind === 'goto-plan') { wGoto('plans', 'plan', id); return true; }
  if (kind === 'goto-workout') { wGoto('workouts', 'workout', id); return true; }
  if (kind === 'goto-exercise') { wExSel = id; navigateToSection('exercises'); return true; }
  if (kind === 'w-phase') { wWorkoutPhase = id; render(); return true; }
  if (kind === 'workout-dup') { wDuplicateWorkout(id); return true; }
  if (kind === 'plan-dup') { wDuplicatePlan(id); return true; }
  if (kind === 'ex-sel') { wExSel = id; render(); return true; }
  if (kind === 'ex-new') { wExerciseModal(null); return true; }
  if (kind === 'ex-edit') { wExerciseModal(id); return true; }
  if (kind === 'food-edit') { detailView = { type: 'food', id, editing: true }; render(); return true; }
  if (kind === 'food-quick') { wQuickFood(); return true; }
  if (kind === 'food-ai') { wFoodEstimate(document.getElementById('fqText'), { cal: 'fqKcal', prot: 'fqProt', carbs: 'fqCarbs', fat: 'fqFat' }, 'fqAiOut', document.querySelector('[data-action="food-ai"]')); return true; }
  if (kind === 'food-ai-edit') { wFoodEstimate(document.getElementById('fnText'), { cal: 'fnCal', prot: 'fnProtein', carbs: 'fnCarbs', fat: 'fnFat' }, 'aiEstOut', document.querySelector('[data-action="food-ai-edit"]')); return true; }
  if (kind === 'food-add-on') { const d = document.getElementById('fqDate'); const t = document.getElementById('fqText'); if (d) d.value = id; if (t) { t.focus(); t.scrollIntoView({ block: 'center' }); } return true; }
  if (kind === 'food-week') { wFoodWeek = id === '0' ? 0 : Math.min(0, wFoodWeek + (+id) * 4); render(); return true; }
  if (kind === 'journal-trash') { flushJournalEntry(); flushJournalNote(); journalView = 'trash'; render(); return true; }
  if (kind === 'journal-move-trash') { flushJournalEntry(); if (journalSel) wTrashJournalEntry(journalSel); return true; }
  if (kind === 'journal-restore') { wRestoreJournalEntry(id); return true; }
  if (kind === 'journal-forever') { wDeleteForever(id); return true; }
  if (kind === 'journal-empty-trash') { wEmptyTrash(); return true; }
  if (kind === 'weight-range') { wWeightRange = id; render(); return true; }
  if (kind === 'weight-quick') {
    const v = wNum(document.getElementById('wqVal').value);
    if (!v) { document.getElementById('wqVal').focus(); return true; }
    if (!backup.weightEntries) backup.weightEntries = {};
    const today = localToday();
    const existing = Object.values(backup.weightEntries).find(e => e.date === today);
    const nid = existing ? existing.id : newId();
    backup.weightEntries[nid] = { id: nid, date: today, weightKg: v };
    saveAndPush(); render(); wToast(`Logged ${v} kg`);
    return true;
  }
  if (kind === 'weight-goal') { const v = wNum(document.getElementById('wgGoal').value); wSetLS(W_GOAL_KEY, v || null); render(); return true; }
  return false;
}

// ---------------------------------------------------------------- AI macro estimates
/** Fills the macro inputs from the text via macroAI.js (Gemini / GPT / Ollama, set up in Settings). */
async function wFoodEstimate(textEl, ids, outId, btn) {
  const out = document.getElementById(outId);
  if (!textEl || !textEl.value.trim()) { if (out) out.textContent = 'Write what you ate first.'; if (textEl) textEl.focus(); return; }
  const label = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Estimating…'; }
  if (out) out.textContent = '';
  try {
    const r = await AI.estimateMacros(textEl.value);
    [[ids.cal, r.calories], [ids.prot, r.protein], [ids.carbs, r.carbs], [ids.fat, r.fat]].forEach(([id, v]) => { const el = document.getElementById(id); if (el && v != null) el.value = v; });
    if (out) out.textContent = `${AI.aiLabel()} estimate: ${r.calories} kcal · ${r.protein ?? '-'} g protein · ${r.carbs ?? '-'} g carbs · ${r.fat ?? '-'} g fat${r.note ? ` (${r.note})` : ''}. Adjust if needed, then save.`;
  } catch (e) { if (out) out.textContent = e.message; }
  if (btn) { btn.disabled = false; btn.innerHTML = label; }
}

function wAISettingsCard() {
  const s = AI.getAISettings();
  const opt = Object.entries(AI.PROVIDERS).map(([k, p]) => [k, p.label]);
  return Card({
    accent: 'habit',
    content: `
      <div class="modal-sub-title" style="margin-top:0;">Food macros</div>
      <p style="color:var(--text-dim);font-size:13px;margin-top:4px;max-width:620px;">Choose how you track food in this browser. An AI key is saved here only, never synced or put into backups.</p>
      <div class="w-ai-form">
        <label>How do you track food?<select id="foodMode">${Object.entries(AI.FOOD_MODES).map(([k, l]) => `<option value="${k}" ${AI.getFoodMode(s) === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label id="aiProvRow">AI provider<select id="aiProv">${opt.map(([k, l]) => `<option value="${k}" ${(s.provider || 'gemini') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <p class="w-dim" id="aiHelp"></p>
        <label id="aiKeyRow">API key<input type="password" id="aiKey" autocomplete="off" spellcheck="false" placeholder="Paste your key" value="${esc(s.apiKey)}" /></label>
        <label id="aiUrlRow">Ollama address<input type="url" id="aiUrl" placeholder="http://localhost:11434" value="${esc(s.ollamaUrl)}" /></label>
        <label id="aiModelRow">Model<input type="text" id="aiModel" spellcheck="false" value="${esc(s.model)}" /></label>
        <div style="display:flex;gap:10px;align-items:center;margin-top:6px;"><button class="w-btn" id="aiTest">Test</button><button class="w-btn p" id="aiSave">Save</button><span class="w-dim" id="aiOut"></span></div>
      </div>`,
  });
}
function wireAISettings() {
  const prov = document.getElementById('aiProv');
  if (!prov) return;
  const fm = document.getElementById('foodMode');
  const read = () => ({ foodMode: fm.value, provider: prov.value, apiKey: document.getElementById('aiKey').value.trim(), model: document.getElementById('aiModel').value.trim(), ollamaUrl: document.getElementById('aiUrl').value.trim() || 'http://localhost:11434' });
  const sync = () => {
    const ai = fm.value === 'ai';
    const p = ai ? AI.PROVIDERS[prov.value] : null;
    document.getElementById('aiProvRow').hidden = !ai;
    document.getElementById('aiKeyRow').hidden = !p || !p.needsKey;
    document.getElementById('aiUrlRow').hidden = prov.value !== 'ollama';
    document.getElementById('aiModelRow').hidden = !p;
    document.getElementById('aiModel').placeholder = p ? p.defaultModel : '';
    document.getElementById('aiTest').hidden = !p;
    document.getElementById('aiHelp').textContent = p ? p.keyHelp : { text: 'Only write what you ate, no kcal or macro fields.', manual: 'Write what you ate, and type kcal and macros yourself if you want.' }[fm.value] || '';
  };
  prov.onchange = sync; fm.onchange = sync;
  const out = document.getElementById('aiOut');
  document.getElementById('aiTest').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; out.textContent = 'Testing…';
    try { out.textContent = await AI.testAI(read()); } catch (err) { out.textContent = err.message; }
    b.disabled = false;
  };
  document.getElementById('aiSave').onclick = () => {
    const v = read();
    if (v.foodMode === 'ai' && !AI.aiReady(v)) { out.textContent = 'Paste an API key first (or pick Ollama).'; return; }
    AI.saveAISettings(v); out.textContent = 'Saved.'; setTimeout(wFoodBackfill, 500);
  };
  sync();
}
