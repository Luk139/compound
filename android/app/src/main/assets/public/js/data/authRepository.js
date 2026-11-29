/**
 * authRepository.js
 * ------------------------------------------------------------------
 * Wraps @capacitor-firebase/authentication's Google Sign-In. This
 * file only handles *who's signed in* - it doesn't touch Firestore
 * or sync any data. That's the next phase, built on top of this.
 *
 * Signed-out users are completely unaffected by anything in this
 * file - the app works exactly as it always has, fully local, until
 * someone actually taps "Sign in."
 * ------------------------------------------------------------------
 */

function plugin() {
  return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.FirebaseAuthentication;
}

/** True if the native Firebase plugin is actually available - false in a browser preview or if google-services.json wasn't present at build time. */
export function isAuthAvailable() {
  return !!plugin();
}

/** The currently signed-in user ({ email, displayName, uid }), or null if signed out / unavailable. */
export async function getCurrentUser() {
  const p = plugin();
  if (!p) return null;
  try {
    const result = await p.getCurrentUser();
    return result && result.user ? result.user : null;
  } catch (e) {
    console.error('getCurrentUser failed', e);
    return null;
  }
}

export async function signInWithGoogle() {
  const p = plugin();
  if (!p) throw new Error('Firebase Authentication isn\'t available in this build.');
  const result = await p.signInWithGoogle();
  return result && result.user ? result.user : null;
}

export async function signOut() {
  const p = plugin();
  if (!p) return;
  await p.signOut();
}

/** Fires `callback(user | null)` immediately with the current state, then again on every sign-in/sign-out. Returns an unsubscribe function. */
export function onAuthStateChange(callback) {
  const p = plugin();
  if (!p) { callback(null); return () => {}; }
  let handle;
  p.addListener('authStateChange', (change) => callback(change && change.user ? change.user : null)).then((h) => { handle = h; });
  getCurrentUser().then(callback);
  return () => { if (handle) handle.remove(); };
}
