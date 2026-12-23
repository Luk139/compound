/**
 * main.js
 * ------------------------------------------------------------------
 * The entry point - loaded last by index.html, after every other
 * module. This is the only file that:
 *   - Wires the router's render() into the renderBus, breaking the
 *     circular dependency between navigation and the screens (see
 *     state/renderBus.js for why that's necessary).
 *   - Sets up the tab bar and settings button click handlers.
 *   - Handles the Android hardware/gesture back button.
 *   - Resumes an in-progress workout draft if the app was closed
 *     mid-session.
 *   - Kicks off the very first render().
 * Nothing else in the app should need to touch top-level wiring
 * like this - if you're adding a new screen, you shouldn't need to
 * edit this file at all (just add it to router.js's dispatch).
 * ------------------------------------------------------------------
 */

import { $settingsBtn, $homeBtn } from './ui/dom.js';
import { closeModal } from './ui/helpers.js';
import { nav, tabHistory, switchTab, pop } from './state/navigation.js';
import { trackStateBox } from './state/trackState.js';
import { setRenderFn, requestRender } from './state/renderBus.js';
import { render } from './router.js';
import { withIosNav } from './ui/iosNav.js';
import { withWidgets, initWidgets } from './widgetBridge.js';
import { withFx, initLookFx } from './ui/lookFx.js';
import { openSettingsModal } from './ui/screens/settings.js';
import { toast } from './ui/helpers.js';
import * as WorkoutRepo from './data/workoutRepository.js';
import * as DraftRepo from './data/draftRepository.js';
import * as AuthRepo from './data/authRepository.js';
import * as SyncRepo from './data/syncRepository.js';
import * as AutoTrackEngine from './data/habitAutoTrack.js';

initLookFx();
setRenderFn(withFx(withWidgets(withIosNav(render))));

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

$settingsBtn.onclick = openSettingsModal;
$homeBtn.onclick = () => switchTab('home');

// Android hardware/gesture back button - by default a single-page app like this has no
// browser history for the WebView to fall back through, so Capacitor's default behavior is
// to just exit the app on any back press. Overriding it here to behave like an in-app back
// button instead: close a modal if one's open, else pop the current screen, else retrace
// which tab you came from, and only actually exit on a second press within ~2 seconds.
let lastBackPressAt = 0;
const appPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
if (appPlugin) {
  appPlugin.addListener('backButton', () => {
    const modalRoot = document.getElementById('modalRoot');
    if (modalRoot && !modalRoot.hidden) { closeModal(); return; }
    if (nav.stack.length > 0) { pop(); return; }
    if (tabHistory.length > 1) {
      tabHistory.pop();
      nav.tab = tabHistory[tabHistory.length - 1];
      nav.stack = [];
      requestRender();
      return;
    }
    const now = Date.now();
    if (now - lastBackPressAt < 2000) {
      appPlugin.exitApp();
    } else {
      lastBackPressAt = now;
      toast('Swipe back again to exit');
    }
  });
  // If the app was backgrounded for a while, its realtime sync listener could have silently gone
  // stale (the same class of issue found and fixed on the website's side) - force a direct
  // catch-up fetch every time the app comes back to the foreground, so a stale listener can never
  // cause data to stay missing beyond the next time the app is actually opened.
  appPlugin.addListener('resume', () => {
    SyncRepo.catchUpFromCloud().then(() => requestRender());
    setTimeout(() => window.dispatchEvent(new Event('compound:ai-settings-saved')), 5000);
    AutoTrackEngine.runAutoTrackChecks().then(newlyTicked => {
      if (newlyTicked.length) { requestRender(); toast(`Auto-ticked: ${newlyTicked.join(', ')}`); }
    });
  });
}

// resume an in-progress workout if the app was closed mid-session (accidental back, OS killing it, etc.)
const draft = DraftRepo.getDraft();
if (draft && WorkoutRepo.getWorkout(draft.workoutId)) {
  trackStateBox.current = draft;
  nav.stack.push({ type: 'track' });
  toast('Resumed your unfinished workout');
}

// If already signed in from a previous session, turn on automatic two-way sync right away -
// no need to visit Settings and tap anything for it to start working.
AuthRepo.getCurrentUser().then(user => {
  if (user) SyncRepo.enableAutoSync(() => { requestRender(); toast('Updated from another device'); });
});

// Check every auto-trackable habit against today's real usage/health data once on boot, the
// same way the sync catch-up runs on the 'resume' listener above - this is the "check when the
// app is opened" model (see habitAutoTrack.js for why an exact-time background check is a
// separate, harder feature deliberately not built here).
AutoTrackEngine.runAutoTrackChecks().then(newlyTicked => {
  if (newlyTicked.length) { requestRender(); toast(`Auto-ticked: ${newlyTicked.join(', ')}`); }
});

// AI food mode: older food notes without numbers get estimated in the background (see foodBackfill.js).
// Waits a bit so the sync catch-up has brought in notes from other devices first.
function backfillFood() {
  import('./data/foodBackfill.js').then(m => m.runFoodBackfill({
    onUpdate: () => requestRender(),
    onDone: (added, stop) => {
      if (added) toast(`AI added macros to ${added} older food note${added === 1 ? '' : 's'}`);
      else if (stop) toast(`AI macros paused: ${stop}`);
    },
  })).catch(() => {});
}
setTimeout(backfillFood, 8000);
window.addEventListener('compound:ai-settings-saved', backfillFood);

requestRender();

// Home-screen widgets: apply habit ticks made on a widget, handle widget buttons, keep widgets fresh.
initWidgets();
