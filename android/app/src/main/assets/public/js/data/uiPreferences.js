/**
 * uiPreferences.js
 * ------------------------------------------------------------------
 * Local-only display preferences - things that change how a screen
 * looks on this device, not user data, so they live in their own
 * localStorage key rather than the synced backup blob (storage.js).
 * Nothing here ever gets pushed to or pulled from Firestore.
 * ------------------------------------------------------------------
 */

const HIDE_PROGRAM_ITEMS_KEY = 'ironlog_hide_program_items';

export function getHideProgramItems() {
  try { return localStorage.getItem(HIDE_PROGRAM_ITEMS_KEY) === 'true'; } catch (e) { return false; }
}

export function setHideProgramItems(value) {
  try { localStorage.setItem(HIDE_PROGRAM_ITEMS_KEY, value ? 'true' : 'false'); } catch (e) { /* ignore */ }
}

/* "Hide private habits": habits marked private (e.g. something you don't want on screen while
 * recording or showing the app to someone) disappear from every screen and the widget on this
 * device while this is on. Per device on purpose: hide them on the phone you're filming with,
 * keep them visible elsewhere. */
const HIDE_PRIVATE_HABITS_KEY = 'ironlog_hide_private_habits';
export function getHidePrivateHabits() {
  try { return localStorage.getItem(HIDE_PRIVATE_HABITS_KEY) === 'true'; } catch (e) { return false; }
}
export function setHidePrivateHabits(value) {
  try { localStorage.setItem(HIDE_PRIVATE_HABITS_KEY, value ? 'true' : 'false'); } catch (e) { /* ignore */ }
}
