/**
 * firebase-init.js
 * ------------------------------------------------------------------
 * Loads Firebase directly from Google's CDN as real ES modules - no
 * npm install, no bundler, matching the phone app's own "no build
 * step" approach. Same Firebase project as the phone app (see
 * ../../website-later/firebase-web-config-reference.js, where this
 * config came from), so signing in with the same Google account
 * here reads the exact data the phone app pushed via Settings →
 * "Sync to cloud."
 * ------------------------------------------------------------------
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged, deleteUser } from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, deleteDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js';

const firebaseConfig = {
  apiKey: 'AIzaSyBoWSJEfSn5eSVtCCcEtnqqVOU3aabsE14',
  authDomain: 'iron-log-5324e.firebaseapp.com',
  projectId: 'iron-log-5324e',
  storageBucket: 'iron-log-5324e.firebasestorage.app',
  messagingSenderId: '652877419320',
  appId: '1:652877419320:web:77dcdda6d229eadf4527cd',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// signInWithPopup hit a confirmed, documented Firebase SDK bug: Google's own accounts.google.com
// sends its own COOP header, which causes Firebase's internal "is the popup still open" watcher
// to see a false-positive "closed" signal within 1-2 seconds - even while the user is still
// mid-sign-in - and it gives up, bouncing back to the sign-in screen. That bug is specific to
// popups (it's about misdetecting a popup window's closed state); a redirect has no popup window
// at all, so this whole class of problem doesn't apply here.
export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  await signInWithRedirect(auth, provider);
}

/** Call once on page load - picks up the result after Google redirects back. */
export async function checkRedirectResult() {
  const result = await getRedirectResult(auth);
  return result ? result.user : null;
}

export function watchAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function signOutOfGoogle() {
  await signOut(auth);
}

/**
 * Permanently deletes this user's Firestore data, then their Firebase Auth account itself -
 * in that order, so a failure partway through never leaves an orphaned auth account with no
 * way to reach its (already-deleted) data, which would be a much worse state to recover from
 * than the reverse. Firebase requires a recent sign-in for self-deletion of an auth account
 * (auth/requires-recent-login) - rather than building a full re-authentication redirect flow
 * (a real added complexity given this app's existing signInWithRedirect-based sign-in, which
 * would need to persist "the user was trying to delete their account" state across a full page
 * reload), this surfaces that specific error clearly so the caller can ask the person to sign
 * out and back in, then try again - their data is already gone at that point regardless, only
 * the empty auth account remains to clean up.
 */
export async function deleteAccountAndData(uid) {
  await deleteDoc(doc(db, 'users', uid, 'backup', 'data'));
  await deleteUser(auth.currentUser);
}

/** Reads the same users/{uid}/backup/data document the phone app writes to. Used once on initial
 *  load; watchBackup() below is what keeps things live afterward. */
export async function fetchBackup(uid) {
  const ref = doc(db, 'users', uid, 'backup', 'data');
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  return data && data.json ? JSON.parse(data.json) : null;
}

let lastKnownUpdatedAt = null;

/**
 * Writes the full backup object back to the exact same document the phone app reads/writes -
 * same shape as the phone's syncRepository.pushToCloud(), so edits made here are picked up
 * automatically by the phone's own realtime listener, and vice versa. This is a whole-document
 * overwrite, same "last write wins" model the phone already uses - there's no separate
 * merge/conflict step, since this is a single-user app syncing between a person's own devices,
 * not a multi-user collaborative document.
 */
export async function pushBackup(uid, backupObj) {
  const ref = doc(db, 'users', uid, 'backup', 'data');
  const updatedAt = new Date().toISOString();
  // Set this BEFORE awaiting the write, not after - Firestore's local optimistic echo can reach
  // our own onSnapshot listener before this promise resolves, and if the guard isn't set yet by
  // then, we'd briefly misidentify our own write as an external change and re-render, which could
  // wipe out an unrelated in-progress edit form elsewhere on the page.
  lastKnownUpdatedAt = updatedAt;
  await setDoc(ref, { json: JSON.stringify(backupObj), updatedAt });
}

/**
 * Subscribes to realtime changes on the backup document - automatic two-way sync with the phone,
 * no page refresh or button press needed to see changes made elsewhere. `onExternalChange(data)`
 * fires only for genuinely external changes (from the phone or another tab), guarded by the same
 * updatedAt comparison the phone side uses, so this device's own writes never trigger a pointless
 * (or, worse, stale-overwriting) self-echo. Returns an unsubscribe function.
 */
export function watchBackup(uid, onExternalChange) {
  const ref = doc(db, 'users', uid, 'backup', 'data');
  const applySnapshot = (snap) => {
    if (!snap.exists()) return;
    const data = snap.data();
    if (!data || !data.json || !data.updatedAt) return;
    if (data.updatedAt === lastKnownUpdatedAt) return; // this tab's own write, echoing back
    lastKnownUpdatedAt = data.updatedAt;
    onExternalChange(JSON.parse(data.json));
  };
  const unsubscribe = onSnapshot(ref, applySnapshot, (err) => console.error('Realtime sync listener error:', err));
  // A realtime listener can silently stop delivering updates on a long-lived tab (backgrounded,
  // laptop slept, network changed) without ever firing the error callback above - it just quietly
  // stops receiving pushes. The one moment we know for sure something changed is when the tab
  // becomes visible again, so force a direct one-time fetch there as a safety net, independent of
  // whatever state the listener itself thinks it's in.
  const onVisible = () => {
    if (document.visibilityState === 'visible') getDoc(ref).then(applySnapshot).catch((err) => console.error('Visibility re-sync failed:', err));
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisible);
  };
}
