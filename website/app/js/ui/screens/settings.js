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

import { icon, toast, openModal, closeModal, confirmModal, withLoading, infoToggle, wireInfoToggles } from '../helpers.js';
import { popToRoot } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as WorkoutRepo from '../../data/workoutRepository.js';
import * as PlanRepo from '../../data/planRepository.js';
import * as BackupRepo from '../../data/backupRepository.js';
import { todayStr } from '../../data/storage.js';
import * as AuthRepo from '../../data/authRepository.js';
import * as SyncRepo from '../../data/syncRepository.js';

export function openSettingsModal() {
  const root = openModal(`
    <h2>Settings</h2>
    <div class="field">
      <label>Account</label> ${infoToggle("Once you're signed in, changes here and on the website sync automatically in the background. Everything still works fine offline, it just picks back up once you're connected again.")}
      <div id="accountSection">
        <p style="color:var(--text-dim);font-size:13px;">Checking sign-in status…</p>
      </div>
    </div>
    <div class="field">
      <label>Backup</label> ${infoToggle("Export saves all your plans, workouts, exercises, and history to a file, useful for moving to a new phone. Restore replaces everything in the app. To add a single workout, plan or program, use Import on its own screen instead.")}
      <div class="btn-row" style="flex-direction:column;">
        <button class="btn primary block" id="exportBtn">${icon('download')} Export backup (.json)</button>
        <button class="btn secondary block" id="importBtn">${icon('upload')} Restore full backup (.json)</button>
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="closeBtn">Close</button>
    </div>
  `);
  root.querySelector('#closeBtn').onclick = closeModal;
  root.querySelector('#exportBtn').onclick = (e) => withLoading(e.currentTarget, 'Exporting…', exportBackup);
  root.querySelector('#importBtn').onclick = (e) => triggerImportFilePicker(e.currentTarget);
  wireInfoToggles(root);
  renderAccountSection(root);
}

async function renderAccountSection(root) {
  const section = root.querySelector('#accountSection');
  if (!AuthRepo.isAuthAvailable()) {
    section.innerHTML = `<p style="color:var(--text-dim);font-size:13px;">Sign-in isn't available in this build - this only works in the installed app once Firebase is set up, not a browser preview.</p>`;
    return;
  }
  const user = await AuthRepo.getCurrentUser();
  if (user) {
    section.innerHTML = `
      <div class="card-row" style="margin-bottom:10px;">
        <div>
          <div class="card-title" style="font-size:14px;">${user.displayName || user.email || 'Signed in'}</div>
          ${user.email ? `<div class="card-sub">${user.email}</div>` : ''}
        </div>
      </div>
      ${SyncRepo.isSyncAvailable() ? `
        <div class="card-sub" style="margin-bottom:10px;color:var(--green);">● Auto-sync on</div>
        <div class="btn-row" style="flex-direction:column;margin-bottom:10px;">
          <button class="btn primary block" id="syncPushBtn">${icon('upload')} Sync to cloud</button>
          <button class="btn secondary block" id="syncPullBtn">${icon('download')} Restore from cloud</button>
        </div>
      ` : ''}
      <button class="btn secondary block" id="signOutBtn">Sign out</button>
    `;
    if (SyncRepo.isSyncAvailable()) {
      section.querySelector('#syncPushBtn').onclick = (e) => withLoading(e.currentTarget, 'Syncing…', async () => {
        try {
          await SyncRepo.pushToCloud();
          toast('Synced to cloud');
        } catch (err) {
          console.error(err);
          toast('Sync failed - see console for details');
        }
      });
      section.querySelector('#syncPullBtn').onclick = async (e) => {
        const ok = await confirmModal('Restore from cloud', 'This replaces everything currently in the app with your cloud backup. This can\'t be undone. Continue?', 'Restore');
        if (!ok) return;
        await withLoading(e.currentTarget, 'Restoring…', async () => {
          try {
            await SyncRepo.pullFromCloud();
            popToRoot();
            requestRender();
            toast('Restored from cloud');
          } catch (err) {
            console.error(err);
            toast(err.message || 'Restore failed');
          }
        });
      };
    }
    section.querySelector('#signOutBtn').onclick = async () => {
      SyncRepo.disableAutoSync();
      await AuthRepo.signOut();
      toast('Signed out');
      renderAccountSection(root);
    };
  } else {
    section.innerHTML = `<button id="signInBtn" style="width:100%;display:flex;align-items:center;justify-content:center;gap:10px;background:#fff;color:#1f1f1f;border:1px solid #dadce0;border-radius:8px;padding:10px 12px;font-size:14px;font-weight:500;font-family:'Roboto',var(--font-body);cursor:pointer;">
      <svg width="18" height="18" viewBox="0 0 48 48">
        <path fill="#FFC107" d="M43.611,20.083H42V20H24v8h11.303c-1.649,4.657-6.08,8-11.303,8c-6.627,0-12-5.373-12-12c0-6.627,5.373-12,12-12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C12.955,4,4,12.955,4,24c0,11.045,8.955,20,20,20c11.045,0,20-8.955,20-20C44,22.659,43.862,21.35,43.611,20.083z"/>
        <path fill="#FF3D00" d="M6.306,14.691l6.571,4.819C14.655,15.108,18.961,12,24,12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C16.318,4,9.656,8.337,6.306,14.691z"/>
        <path fill="#4CAF50" d="M24,44c5.166,0,9.86-1.977,13.409-5.192l-6.19-5.238C29.211,35.091,26.715,36,24,36c-5.202,0-9.619-3.317-11.283-7.946l-6.522,5.025C9.505,39.556,16.227,44,24,44z"/>
        <path fill="#1976D2" d="M43.611,20.083H42V20H24v8h11.303c-0.792,2.237-2.231,4.166-4.087,5.571c0.001-0.001,0.002-0.001,0.003-0.002l6.19,5.238C36.971,39.205,44,34,44,24C44,22.659,43.862,21.35,43.611,20.083z"/>
      </svg>
      Sign in with Google
    </button>`;
    section.querySelector('#signInBtn').onclick = (e) => withLoading(e.currentTarget, 'Signing in…', async () => {
      try {
        const signedInUser = await AuthRepo.signInWithGoogle();
        if (signedInUser) {
          toast('Signed in');
          renderAccountSection(root);
          SyncRepo.enableAutoSync(() => { popToRoot(); requestRender(); toast('Updated from another device'); });
        }
      } catch (err) {
        console.error(err);
        toast('Sign-in failed - see console for details');
      }
    });
  }
}

async function exportBackup() {
  const plugins = window.Capacitor && window.Capacitor.Plugins;
  if (!plugins || !plugins.Filesystem) {
    toast('Export needs the installed app - this only works on your phone, not a browser preview');
    return;
  }
  try {
    const json = JSON.stringify(BackupRepo.all(), null, 2);
    const filename = `compound-backup-${todayStr()}.json`;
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

      // full backup - replaces everything
      if (!parsed.exercises || !parsed.workouts || !parsed.plans) {
        toast('That doesn\'t look like an Compound backup file');
        return;
      }
      const ok = await confirmModal('Import backup', 'This replaces everything currently in the app with the contents of this backup file. This can\'t be undone. Continue?', 'Import & Replace');
      if (ok) {
        BackupRepo.restore(parsed);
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
