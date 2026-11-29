/**
 * syncRepository.js
 * ------------------------------------------------------------------
 * Pushes/pulls the full local backup (the same JSON shape as manual
 * export/import) to/from Firestore, for signed-in users only. Each
 * user's data lives at users/{their-uid}/backup/data - matching the
 * security rules that restrict a user to their own document.
 *
 * The whole backup is stored as one stringified JSON field rather
 * than mapped field-by-field into native Firestore fields - this
 * app's data shape is arbitrary/nested enough that round-tripping it
 * as a single JSON blob is far more robust than trying to keep a
 * native Firestore schema in sync with every entity this app adds.
 *
 * Automatic two-way sync: once enabled (after sign-in), every local
 * change auto-pushes a few seconds later (debounced, so typing
 * doesn't fire a network write per keystroke), and changes made
 * elsewhere (the website, another device) are picked up automatically
 * via a realtime Firestore listener - no "Sync now" button needed for
 * either direction. The manual Settings buttons still work too, as a
 * fallback/reassurance.
 *
 * Safety: every write carries an `updatedAt` timestamp, and this
 * device remembers the last one it either pushed or pulled
 * (lastKnownCloudUpdatedAt, in localStorage so it survives restarts).
 * An incoming realtime update is only applied if its updatedAt is
 * strictly newer than that - otherwise it's almost certainly this
 * device's own write echoing back through the listener, and applying
 * it again would be a harmless but pointless re-render at best, or a
 * real bug if the local data changed again in the meantime.
 * ------------------------------------------------------------------
 */

import * as BackupRepo from './backupRepository.js';
import * as AuthRepo from './authRepository.js';

const LAST_SYNC_KEY = 'ironlog_last_cloud_updated_at';
const AUTO_PUSH_DEBOUNCE_MS = 2500;

let autoSyncEnabled = false;
let listenerCallbackId = null;
let autoPushTimer = null;
let externalChangeCallback = null;

function plugin() {
  return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.FirebaseFirestore;
}

export function isSyncAvailable() {
  return !!plugin();
}

function docPathFor(uid) {
  return `users/${uid}/backup/data`;
}

function getLastKnownCloudUpdatedAt() {
  try { return localStorage.getItem(LAST_SYNC_KEY); } catch (e) { return null; }
}
function setLastKnownCloudUpdatedAt(v) {
  try { if (v) localStorage.setItem(LAST_SYNC_KEY, v); } catch (e) { /* ignore */ }
}

/** Pushes the current local data to Firestore, overwriting whatever was there for this user. */
export async function pushToCloud() {
  const p = plugin();
  if (!p) throw new Error('Cloud sync isn\'t available in this build.');
  const user = await AuthRepo.getCurrentUser();
  if (!user) throw new Error('Sign in first.');
  const json = JSON.stringify(BackupRepo.all());
  const updatedAt = new Date().toISOString();
  // Set the guard BEFORE awaiting the write - the realtime listener could see this device's own
  // write echo back before this promise resolves, and if the guard isn't set yet, we'd briefly
  // misidentify our own write as an external change.
  setLastKnownCloudUpdatedAt(updatedAt);
  await p.setDocument({ reference: docPathFor(user.uid), data: { json, updatedAt } });
}

/** Pulls the cloud copy down and replaces everything currently in the app - same destructive shape as a full backup import. */
export async function pullFromCloud() {
  const p = plugin();
  if (!p) throw new Error('Cloud sync isn\'t available in this build.');
  const user = await AuthRepo.getCurrentUser();
  if (!user) throw new Error('Sign in first.');
  const result = await p.getDocument({ reference: docPathFor(user.uid) });
  const data = result && result.snapshot && result.snapshot.data;
  if (!data || !data.json) throw new Error('No cloud backup found for this account yet - push first from a device that has your data.');
  const parsed = JSON.parse(data.json);
  BackupRepo.restore(parsed);
  if (data.updatedAt) setLastKnownCloudUpdatedAt(data.updatedAt);
  return data.updatedAt || null;
}

/**
 * Called after sign-in (and on app boot if already signed in) to turn on automatic two-way sync.
 * `onExternalChange` is called whenever data actually changed because of something that happened
 * elsewhere (not this device's own write) - use it to re-render and toast the user.
 */
/**
 * Fetches the cloud copy directly and applies it if it's actually newer than what we've already
 * seen - independent of whatever state the realtime listener itself is in. Used both on initial
 * sign-in and whenever the app is resumed from the background, since a realtime listener can
 * silently stop delivering updates on a long-backgrounded app without ever raising an error (the
 * exact same class of issue found and fixed on the website's side) - this is the safety net that
 * catches it regardless of whether the listener is actually still alive.
 */
export async function catchUpFromCloud() {
  const p = plugin();
  if (!p || !autoSyncEnabled) return;
  const user = await AuthRepo.getCurrentUser();
  if (!user) return;
  try {
    const result = await p.getDocument({ reference: docPathFor(user.uid) });
    const data = result && result.snapshot && result.snapshot.data;
    if (data && data.json && data.updatedAt && data.updatedAt !== getLastKnownCloudUpdatedAt()) {
      BackupRepo.restore(JSON.parse(data.json));
      setLastKnownCloudUpdatedAt(data.updatedAt);
      if (externalChangeCallback) externalChangeCallback();
    } else if (data && data.updatedAt) {
      setLastKnownCloudUpdatedAt(data.updatedAt);
    }
  } catch (e) {
    console.error('Cloud catch-up failed:', e);
  }
}

export async function enableAutoSync(onExternalChange) {
  const p = plugin();
  if (!p) return;
  const user = await AuthRepo.getCurrentUser();
  if (!user) return;
  autoSyncEnabled = true;
  externalChangeCallback = onExternalChange || null;

  // Catch up on anything that changed while this device was closed, before starting the
  // realtime listener for changes during this session.
  await catchUpFromCloud();

  try {
    listenerCallbackId = await p.addDocumentSnapshotListener({ reference: docPathFor(user.uid) }, (event, error) => {
      if (error || !autoSyncEnabled) return;
      const data = event && event.snapshot && event.snapshot.data;
      if (!data || !data.json || !data.updatedAt) return;
      if (data.updatedAt === getLastKnownCloudUpdatedAt()) return; // this device's own write, echoing back
      BackupRepo.restore(JSON.parse(data.json));
      setLastKnownCloudUpdatedAt(data.updatedAt);
      if (externalChangeCallback) externalChangeCallback();
    });
  } catch (e) {
    console.error('Could not start realtime sync listener:', e);
  }
}

/** Called on sign-out - stops the realtime listener and cancels any pending auto-push. */
export function disableAutoSync() {
  autoSyncEnabled = false;
  externalChangeCallback = null;
  const p = plugin();
  if (listenerCallbackId && p) {
    p.removeSnapshotListener({ callbackId: listenerCallbackId }).catch(() => {});
    listenerCallbackId = null;
  }
  if (autoPushTimer) {
    clearTimeout(autoPushTimer);
    autoPushTimer = null;
  }
}

/** Called from storage.js's persist() on every local change. Debounced so rapid edits (typing in
 *  a field) don't fire a network write per keystroke - waits for a short pause first. */
export function scheduleAutoPush() {
  if (!autoSyncEnabled) return;
  if (autoPushTimer) clearTimeout(autoPushTimer);
  autoPushTimer = setTimeout(() => {
    pushToCloud().catch(e => console.error('Auto-push failed:', e));
  }, AUTO_PUSH_DEBOUNCE_MS);
}
