/**
 * screens/settings.js
 * ------------------------------------------------------------------
 * The Settings modal (gear icon) and everything backup/sharing
 * related: full export/import (destructive - see backupRepository's
 * restore()), and non-destructive sharing of a single workout or
 * plan (see backupRepository's buildWorkoutSharePackage /
 * buildPlanSharePackage / mergeImportPackage).
 *
 * The actual file I/O goes through Capacitor's Filesystem + Share
 * plugins, accessed via window.Capacitor.Plugins rather than an
 * import - these are native plugins injected by the Capacitor
 * runtime at startup, not something bundled into the web app itself.
 * ------------------------------------------------------------------
 */

import { icon, esc, toast, openModal, closeModal, confirmModal, withLoading, setTopbar, largeTitle, wireCheckRows } from '../helpers.js';
import * as ExportSections from '../../data/exportSections.js';
import { $app } from '../dom.js';
import { popToRoot, push, pop, switchTab } from '../../state/navigation.js';
import * as PinRepo from '../../data/pinRepository.js';
import * as ProgramRepo from '../../data/programRepository.js';
import { requestRender } from '../../state/renderBus.js';
import * as WorkoutRepo from '../../data/workoutRepository.js';
import * as PlanRepo from '../../data/planRepository.js';
import * as BackupRepo from '../../data/backupRepository.js';
import { todayStr } from '../../data/storage.js';
import * as AuthRepo from '../../data/authRepository.js';
import * as SyncRepo from '../../data/syncRepository.js';
import * as AI from '../../data/macroAI.js';
import { notesWithoutMacros, backfillProgress } from '../../data/foodBackfill.js';
import { getHidePrivateHabits, setHidePrivateHabits } from '../../data/uiPreferences.js';
import { getAppearance, setAppearance, PRESETS, seasonFor } from '../../data/appearance.js';

/** Provider, key, model for AI macro estimates. Stored only on this device (see macroAI.js). */
export function openAISettingsModal() {
  const s = AI.getAISettings();
  let mode = AI.getFoodMode(s);
  let provider = s.provider || 'gemini';
  const root = openModal(`
    <h2>Food Macros</h2>
    <div class="field"><label>How do you track food?</label><div class="g-seg" id="foodMode">
      ${[['text', 'Just food'], ['manual', 'Manual'], ['ai', 'AI']].map(([k, l]) => `<button type="button" data-m="${k}">${l}</button>`).join('')}
    </div><p class="hf-hint" id="modeHelp"></p><p class="hf-hint" id="bfInfo"></p></div>
    <div class="field" id="goalField"><label>Daily kcal goal (optional)</label><input type="number" inputmode="numeric" id="kcalGoal" placeholder="e.g. 2400" value="${esc(s.kcalGoal || '')}" /><p class="hf-hint">Today then shows how much is left after each meal.</p></div>
    <div id="aiBlock">
    <div class="field"><label>AI provider</label><div class="g-seg" id="aiProv">
      ${[['gemini', 'Gemini'], ['openai', 'GPT'], ['ollama', 'Ollama']].map(([k, l]) => `<button type="button" data-p="${k}" class="${provider === k ? 'on' : ''}">${l}</button>`).join('')}
    </div><p class="hf-hint" id="aiHelp"></p></div>
    <div class="field" id="aiKeyField"><label>API key</label><input type="password" id="aiKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your key" value="${esc(s.apiKey)}" /></div>
    <div class="field" id="aiUrlField"><label>Ollama address</label><input type="url" id="aiUrl" autocapitalize="off" placeholder="http://192.168.1.20:11434" value="${esc(s.ollamaUrl)}" /><p class="hf-hint">On a phone, use your PC's address on the home Wi-Fi, not localhost.</p></div>
    <div class="field" id="aiModelField"><label>Model</label><input type="text" id="aiModel" autocapitalize="off" spellcheck="false" value="${esc(s.model)}" /></div>
    <button type="button" class="btn ghost small" id="aiTest">Test connection</button>
    <p class="hf-hint" id="aiTestOut"></p>
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="aiCancel">Cancel</button>
      <button class="btn primary" id="aiSave">Save</button>
    </div>
  `);
  const sync = () => {
    const p = AI.PROVIDERS[provider];
    root.querySelectorAll('#foodMode button').forEach(b => b.classList.toggle('on', b.dataset.m === mode));
    root.querySelector('#modeHelp').textContent = { text: 'Only write what you ate. No kcal or macro fields.', manual: 'Write what you ate, and type kcal and macros yourself if you want.', ai: 'Write what you ate and save. The AI fills in kcal and macros a few seconds later, only for what you added. You can still change them.' }[mode];
    root.querySelector('#aiBlock').hidden = mode !== 'ai';
    root.querySelector('#goalField').hidden = mode === 'text';
    const bp = backfillProgress(), left = notesWithoutMacros().length;
    root.querySelector('#bfInfo').textContent = mode !== 'ai' ? '' : bp.running ? `Filling in older notes: ${bp.done} of ${bp.total} done.` : left ? `${left} older food note${left === 1 ? ' has' : 's have'} no numbers yet. They get estimated in the background after you save.` : '';
    root.querySelectorAll('#aiProv button').forEach(b => b.classList.toggle('on', b.dataset.p === provider));
    root.querySelector('#aiKeyField').hidden = !p.needsKey;
    root.querySelector('#aiUrlField').hidden = provider !== 'ollama';
    root.querySelector('#aiModel').placeholder = p.defaultModel;
    root.querySelector('#aiHelp').textContent = p.keyHelp;
  };
  const read = () => ({ foodMode: mode, provider, apiKey: root.querySelector('#aiKey').value.trim(), model: root.querySelector('#aiModel').value.trim(), ollamaUrl: root.querySelector('#aiUrl').value.trim() || 'http://localhost:11434', kcalGoal: parseInt(root.querySelector('#kcalGoal').value, 10) || '' });
  root.querySelector('#aiCancel').onclick = closeModal;
  root.querySelectorAll('#aiProv button').forEach(b => b.onclick = () => { provider = b.dataset.p; sync(); });
  root.querySelectorAll('#foodMode button').forEach(b => b.onclick = () => { mode = b.dataset.m; sync(); });
  root.querySelector('#aiTest').onclick = async (e) => {
    const out = root.querySelector('#aiTestOut');
    out.textContent = 'Testing…';
    try { out.textContent = await withLoading(e.currentTarget, 'Testing…', () => AI.testAI(read())); }
    catch (err) { out.textContent = err.message; }
  };
  root.querySelector('#aiSave').onclick = () => {
    const v = read();
    if (mode === 'ai' && !AI.aiReady(v)) { root.querySelector('#aiTestOut').textContent = 'Paste an API key first (or pick Ollama).'; return; }
    AI.saveAISettings(v); closeModal(); requestRender(); toast('Saved');
    // AI turned on: fill in older food notes that have no numbers yet (runs in the background)
    if (mode === 'ai') window.dispatchEvent(new Event('compound:ai-settings-saved'));
  };
  sync();
}

/** The gear icon / Home row: Settings is a full screen now (was a pop-up). */
export function openSettingsModal() {
  push({ type: 'settings' });
}

export function renderSettings() {
  setTopbar({ title: 'Settings', back: pop });
  $app.innerHTML = `
    ${largeTitle('Settings')}
    <div class="g-card" id="accountSection"><div class="g-row"><span class="g-grow dim">Checking sign-in…</span></div></div>
    <div id="syncSection"></div>
    <div class="g-label">Appearance</div>
    <div class="g-card" id="appearanceCard"></div>
    <div class="g-foot">Only on this device. Seasonal themes: Christmas from Dec 20 to 26 and New Year on Dec 31 and Jan 1. Animations also stay off when "Reduce motion" is on in your phone's settings.</div>
    <div class="g-label">Training</div>
    <div class="g-card">
      <div class="g-row tap" id="currentProgramRow"><span class="g-grow">Current Program</span><span class="g-val">${esc(currentProgramName())}</span><span class="g-chev">›</span></div>
    </div>
    <div class="g-label">Habits</div>
    <div class="g-card">
      <label class="g-row tap"><span class="g-grow">Hide private habits</span><input type="checkbox" class="g-sw" id="hidePrivateSw" ${getHidePrivateHabits() ? 'checked' : ''} /></label>
    </div>
    <div class="g-foot">Habits you marked as private disappear from every screen and the widget on this phone, e.g. while recording or showing the app. Nothing is deleted. Mark a habit private in its edit screen.</div>
    <div class="g-label">Food</div>
    <div class="g-card">
      <div class="g-row tap" id="aiRow"><span class="g-grow">Macros</span><span class="g-val">${{ text: 'Not tracked', manual: 'Entered myself', ai: AI.aiReady() ? `AI (${esc(AI.aiLabel())})` : 'AI (not set up)' }[AI.getFoodMode()]}</span><span class="g-chev">›</span></div>
    </div>
    <div class="g-foot">Write what you ate and nothing else, add kcal and macros yourself, or let Gemini, GPT or Ollama estimate them. An AI key stays on this phone.</div>
    <div class="g-label">Backup</div>
    <div class="g-card g-actions">
      <button type="button" class="g-action" id="exportBtn">Export…</button>
      <button type="button" class="g-action" id="importBtn">Import / Restore…</button>
    </div>
    <div class="g-foot">Export everything (a full backup, e.g. for a new phone) or only parts, like just workouts and runs. Importing a full backup replaces everything; a partial file only replaces what it contains. To add a single workout, plan or program, use Import on its own screen.</div>
    <div class="g-card" style="margin-top:28px"><div class="g-row"><span class="g-grow">Version</span><span class="g-val">2026.12 ${document.documentElement.classList.contains('ios') ? '(iPhone)' : '(Android)'}</span></div></div>
    <div id="signOutSection"></div>
  `;
  document.getElementById('exportBtn').onclick = openExportSheet;
  document.getElementById('importBtn').onclick = (e) => triggerImportFilePicker(e.currentTarget);
  document.getElementById('aiRow').onclick = openAISettingsModal;
  document.getElementById('hidePrivateSw').onchange = (e) => {
    setHidePrivateHabits(e.target.checked);
    requestRender(); // widget + other screens pick it up on their next render
    toast(e.target.checked ? 'Private habits hidden' : 'Private habits shown');
  };
  document.getElementById('currentProgramRow').onclick = () => {
    const id = PinRepo.getPinnedProgramId();
    if (id) push({ type: 'programDetail', id }); else switchTab('programs');
  };
  renderAppearanceCard();
  renderAccountSection();
}

/** Home look, accent color, animations and seasonal themes (data/appearance.js). */
function renderAppearanceCard() {
  const box = document.getElementById('appearanceCard');
  if (!box) return;
  const a = getAppearance();
  const isPreset = PRESETS.some(p => p[1].toLowerCase() === a.accent.toLowerCase());
  const mini = look => `<span class="ap-mini ap-${look}">${look === 'clean' ? '<i></i><i></i><i></i><i></i><i></i>' : '<i class="h"></i><i></i><i></i><i></i><i></i><i></i><i></i>'}</span>`;
  box.innerHTML = `
    <div class="ap-looks">${['clean', 'classic'].map(l => `<button type="button" class="ap-look ${a.look === l ? 'on' : ''}" data-look="${l}">${mini(l)}<span>${l === 'clean' ? 'Clean' : 'Classic'}</span></button>`).join('')}</div>
    <div class="ap-sw">${PRESETS.map(([n, c]) => `<button type="button" class="ap-dot ${a.accent.toLowerCase() === c.toLowerCase() ? 'on' : ''}" data-c="${c}" style="--dot:${c}" aria-label="${n}"><i></i><span>${n}</span></button>`).join('')}
      <label class="ap-dot ap-custom ${isPreset ? '' : 'on'}" style="--dot:${isPreset ? '#888' : a.accent}" aria-label="Custom color"><i></i><span>Custom</span><input type="color" id="apColor" value="${a.accent}" /></label></div>
    ${a.recent.length ? `<div class="ap-recent"><small>Recent</small>${a.recent.map(c => `<button type="button" class="ap-dot sm" data-c="${c}" style="--dot:${c}"><i></i></button>`).join('')}</div>` : ''}
    <label class="g-row tap"><span class="g-grow">Animations</span><input type="checkbox" class="g-sw" id="apAnim" ${a.animations ? 'checked' : ''} /></label>
    <label class="g-row tap"><span class="g-grow">Seasonal themes${seasonFor() ? ' <small class="g-sub">On right now</small>' : ''}</span><input type="checkbox" class="g-sw" id="apSeason" ${a.seasonal ? 'checked' : ''} /></label>`;
  box.querySelectorAll('[data-look]').forEach(b => b.onclick = () => { setAppearance({ look: b.dataset.look }); renderAppearanceCard(); toast(b.dataset.look === 'classic' ? 'Classic look on' : 'Clean look on'); });
  box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { setAppearance({ accent: b.dataset.c }); renderAppearanceCard(); });
  const col = box.querySelector('#apColor');
  col.oninput = () => { document.documentElement.style.setProperty('--accent-text', col.value); document.documentElement.style.setProperty('--habit', col.value); };
  col.onchange = () => { setAppearance({ accent: col.value.toLowerCase() }); renderAppearanceCard(); };
  box.querySelector('#apAnim').onchange = e => setAppearance({ animations: e.target.checked });
  box.querySelector('#apSeason').onchange = e => { setAppearance({ seasonal: e.target.checked }); requestRender(); };
}

function currentProgramName() {
  const id = PinRepo.getPinnedProgramId();
  const p = id ? ProgramRepo.getProgram(id) : null;
  return p ? p.name : 'None';
}

async function renderAccountSection() {
  const section = document.getElementById('accountSection');
  const syncSection = document.getElementById('syncSection');
  const signOutSection = document.getElementById('signOutSection');
  if (!section) return;
  if (!AuthRepo.isAuthAvailable()) {
    section.innerHTML = `<div class="g-row"><span class="g-grow dim">Sign-in isn't available in this build (browser preview).</span></div>`;
    return;
  }
  const user = await AuthRepo.getCurrentUser();
  if (!document.getElementById('accountSection')) return; // left the screen meanwhile
  if (user) {
    const name = user.displayName || user.email || 'Signed in';
    section.innerHTML = `<div class="g-row st-account"><span class="st-avatar">${esc(name.trim().charAt(0).toUpperCase())}</span><span class="g-grow"><b>${esc(name)}</b>${user.email ? `<small class="g-sub">${esc(user.email)}</small>` : ''}</span></div>`;
    if (SyncRepo.isSyncAvailable()) {
      syncSection.innerHTML = `
        <div class="g-label">Sync</div>
        <div class="g-card">
          <div class="g-row"><span class="g-grow">Auto-sync</span><span class="g-val" style="color:var(--green)">On</span></div>
          <button type="button" class="g-action" id="syncPushBtn">Sync Now</button>
          <button type="button" class="g-action" id="syncPullBtn">Restore from Cloud…</button>
        </div>
        <div class="g-foot">Changes sync in the background with the website and your other devices. Offline is fine, it catches up later.</div>`;
      document.getElementById('syncPushBtn').onclick = (e) => withLoading(e.currentTarget, 'Syncing…', async () => {
        try { await SyncRepo.pushToCloud(); toast('Synced to cloud'); }
        catch (err) { console.error(err); toast('Sync failed - see console for details'); }
      });
      document.getElementById('syncPullBtn').onclick = async (e) => {
        const ok = await confirmModal('Restore from cloud', 'This replaces everything currently in the app with your cloud backup. This can\'t be undone. Continue?', 'Restore');
        if (!ok) return;
        await withLoading(e.currentTarget, 'Restoring…', async () => {
          try { await SyncRepo.pullFromCloud(); popToRoot(); requestRender(); toast('Restored from cloud'); }
          catch (err) { console.error(err); toast(err.message || 'Restore failed'); }
        });
      };
    }
    signOutSection.innerHTML = `<div class="g-card" style="margin-top:28px"><button type="button" class="g-action danger center" id="signOutBtn">Sign Out</button></div>`;
    document.getElementById('signOutBtn').onclick = async () => {
      SyncRepo.disableAutoSync();
      await AuthRepo.signOut();
      toast('Signed out');
      requestRender();
    };
  } else {
    syncSection.innerHTML = '';
    signOutSection.innerHTML = '';
    section.innerHTML = `
      <div class="g-row st-account"><span class="st-avatar">?</span><span class="g-grow"><b>Not signed in</b><small class="g-sub">Sign in to sync with the website and your other phone.</small></span></div>
      <button type="button" class="g-action" id="signInBtn">Sign in with Google</button>`;
    document.getElementById('signInBtn').onclick = (e) => withLoading(e.currentTarget, 'Signing in…', async () => {
      try {
        const signedInUser = await AuthRepo.signInWithGoogle();
        if (signedInUser) {
          toast('Signed in');
          renderAccountSection();
          SyncRepo.enableAutoSync(() => { popToRoot(); requestRender(); toast('Updated from another device'); });
        }
      } catch (err) {
        console.error(err);
        toast('Sign-in failed - see console for details');
      }
    });
  }
}

const EXPORT_CHOICE_KEY = 'compound_export_sections';
function lastExportChoice() {
  try { const v = JSON.parse(localStorage.getItem(EXPORT_CHOICE_KEY) || 'null'); if (Array.isArray(v) && v.length) return v; } catch (e) { /* ignore */ }
  return ExportSections.ALL_SECTION_IDS;
}

/** Pick what goes into the file: everything (a full backup), or e.g. only workouts and runs. */
function openExportSheet() {
  const chosen = lastExportChoice();
  const hidePrivate = getHidePrivateHabits();
  const root = openModal(`
    <h2>Export</h2>
    <p class="hf-hint" style="margin-top:-4px">Choose what goes into the file. Everything ticked is a full backup.</p>
    <div class="check-list exp-list" id="expList">
      ${ExportSections.SECTIONS.map(sec => `
        <label class="check-row" data-row="${sec.id}">
          <input type="checkbox" value="${sec.id}" ${chosen.includes(sec.id) ? 'checked' : ''} />
          <span class="cr-name">${esc(sec.label)}<small class="g-sub">${esc(sec.hint)}</small></span>
        </label>`).join('')}
    </div>
    <p class="hf-hint">${hidePrivate ? 'Private habits are left out, because "Hide private habits" is on.' : 'Private habits are included. Turn on "Hide private habits" to leave them out.'}</p>
    <div class="modal-actions">
      <button class="btn secondary" id="expCancel">Cancel</button>
      <button class="btn primary" id="expGo">Export</button>
    </div>
  `);
  wireCheckRows(root);
  root.querySelector('#expCancel').onclick = closeModal;
  root.querySelector('#expGo').onclick = async (e) => {
    const ids = [...root.querySelectorAll('#expList input:checked')].map(i => i.value);
    if (!ids.length) { toast('Tick at least one thing to export'); return; }
    try { localStorage.setItem(EXPORT_CHOICE_KEY, JSON.stringify(ids)); } catch (err) { /* ignore */ }
    await withLoading(e.currentTarget, 'Exporting…', () => exportBackup(ids));
    closeModal();
  };
}

async function exportBackup(sectionIds = ExportSections.ALL_SECTION_IDS) {
  const plugins = window.Capacitor && window.Capacitor.Plugins;
  if (!plugins || !plugins.Filesystem) {
    toast('Export needs the installed app - this only works on your phone, not a browser preview');
    return;
  }
  try {
    const pkg = ExportSections.buildExport(BackupRepo.all(), sectionIds, { hidePrivate: getHidePrivateHabits() });
    const json = JSON.stringify(pkg, null, 2);
    const filename = `compound-${ExportSections.exportFileTag(sectionIds)}-${todayStr()}.json`;
    await plugins.Filesystem.writeFile({ path: filename, data: json, directory: 'CACHE', encoding: 'utf8' });
    const { uri } = await plugins.Filesystem.getUri({ path: filename, directory: 'CACHE' });
    if (plugins.Share) {
      await plugins.Share.share({ title: 'Compound Backup', text: 'Compound data backup', files: [uri], dialogTitle: 'Save your Compound backup' });
    } else {
      toast('Backup saved, but the Share plugin isn\'t available to send it anywhere');
    }
  } catch (e) {
    console.error(e);
    toast('Export failed - see console for details');
  }
}

/** Shares a single workout or plan (+ its exercises/run templates) as a small package a friend can import without touching anything already in their app. */
async function sharePackage(pkg, filename, itemLabel) {
  const plugins = window.Capacitor && window.Capacitor.Plugins;
  if (!plugins || !plugins.Filesystem) {
    toast('Sharing needs the installed app - this only works on your phone, not a browser preview');
    return;
  }
  try {
    const json = JSON.stringify(pkg, null, 2);
    await plugins.Filesystem.writeFile({ path: filename, data: json, directory: 'CACHE', encoding: 'utf8' });
    const { uri } = await plugins.Filesystem.getUri({ path: filename, directory: 'CACHE' });
    if (plugins.Share) {
      await plugins.Share.share({ title: `Compound - ${itemLabel}`, text: `${itemLabel} for Compound - import this to add it without losing anything of your own.`, files: [uri], dialogTitle: 'Send this workout' });
    } else {
      toast('Saved, but the Share plugin isn\'t available to send it anywhere');
    }
  } catch (e) {
    console.error(e);
    toast('Share failed - see console for details');
  }
}

export function shareWorkout(workoutId) {
  const w = WorkoutRepo.getWorkout(workoutId);
  if (!w) return;
  const pkg = BackupRepo.buildWorkoutSharePackage(workoutId);
  sharePackage(pkg, `compound-workout-${w.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`, w.name);
}

export function sharePlan(planId) {
  const p = PlanRepo.getPlan(planId);
  if (!p) return;
  const pkg = BackupRepo.buildPlanSharePackage(planId);
  sharePackage(pkg, `compound-plan-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`, p.name);
}

// ---- scoped import: "Import plan/program/workout (.json)" on each list screen ----
// Only ever merges (never the full restore), and only accepts the matching shareType, so a
// full backup can't be restored by accident from these buttons.

const SHARE_SCREEN = { workout: 'Workouts', plan: 'Plans', program: 'Programs' };

function plural(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; }

async function confirmAndMergeShare(parsed) {
  const counts = [];
  const n = k => (parsed[k] ? Object.keys(parsed[k]).length : 0);
  if (n('programs')) counts.push(plural(n('programs'), 'program'));
  if (n('plans')) counts.push(plural(n('plans'), 'plan'));
  if (n('workouts')) counts.push(plural(n('workouts'), 'workout'));
  if (n('runTemplates')) counts.push(plural(n('runTemplates'), 'run'));
  const ok = await confirmModal('Add shared ' + parsed.shareType, `Adds ${counts.join(', ')} to your library. Existing exercises are reused by name. Nothing you already have is changed or removed.`, 'Add to my library', true);
  if (ok) {
    BackupRepo.mergeImportPackage(parsed);
    popToRoot();
    requestRender();
    toast('Added to your library 💪');
  }
}

export function importShareButtonHtml(type) {
  return `<div class="btn-row" style="margin-bottom:10px;"><button class="btn ghost small" id="importShareBtn">${icon('upload')} Import ${type} (.json)</button></div>`;
}

export function wireImportShareButton(type) {
  const b = document.getElementById('importShareBtn');
  if (b) b.onclick = (e) => triggerShareImportPicker(type, e.currentTarget);
}

export function triggerShareImportPicker(expectedType, button) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    document.body.removeChild(input);
    if (!file) return;
    await withLoading(button, 'Importing…', async () => {
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== 'object') { toast('That doesn\'t look like an Compound file'); return; }
        if (!parsed.shareType) { toast('That\'s a full backup. Restore it from Settings.'); return; }
        if (parsed.shareType !== expectedType) {
          toast(`That's a shared ${parsed.shareType}. Import it from ${SHARE_SCREEN[parsed.shareType] || 'its own screen'}.`);
          return;
        }
        await confirmAndMergeShare(parsed);
      } catch (e) {
        console.error(e);
        toast('Could not read that file - make sure it\'s a valid Compound file');
      }
    });
  });
  input.click();
}

export function triggerImportFilePicker(button) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    document.body.removeChild(input);
    if (!file) return;
    await withLoading(button, 'Importing…', async () => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') {
        toast('That doesn\'t look like an Compound file');
        return;
      }

      // shared workout/plan/program - adds to your library, never touches or replaces anything you already have
      if (parsed.shareType === 'workout' || parsed.shareType === 'plan' || parsed.shareType === 'program') {
        await confirmAndMergeShare(parsed);
        return;
      }

      // full backup replaces everything; a partial export only replaces what's in it
      if (!ExportSections.isImportable(parsed)) {
        toast('That doesn\'t look like a Compound backup file');
        return;
      }
      const parts = ExportSections.importLabels(parsed);
      const ok = parts
        ? await confirmModal('Import', `This file only has: ${parts.join(', ')}. Those get replaced with the file's contents, everything else stays as it is. This can't be undone. Continue?`, 'Import & Replace')
        : await confirmModal('Import backup', 'This replaces everything currently in the app with the contents of this backup file. This can\'t be undone. Continue?', 'Import & Replace');
      if (ok) {
        BackupRepo.restore(ExportSections.applyImport(BackupRepo.all(), parsed));
        popToRoot();
        requestRender();
        toast('Backup imported');
      }
    } catch (e) {
      console.error(e);
      toast('Could not read that file - make sure it\'s a valid Compound file');
    }
    });
  });
  input.click();
}
