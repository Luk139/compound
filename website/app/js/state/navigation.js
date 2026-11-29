/**
 * navigation.js
 * ------------------------------------------------------------------
 * The app's navigation state: which bottom tab is active, and the
 * stack of screens pushed on top of it (e.g. Plans -> a specific
 * plan -> that plan's workout). There's a single shared stack, not
 * one per tab - switching tabs always resets it, so "going back" to
 * a previous tab always lands on that tab's root screen, never a
 * deep screen you'd left it on.
 *
 * `nav` and `tabHistory` are plain mutable objects/arrays exported
 * directly - every module that imports them shares the same
 * reference, so mutating their contents (nav.tab = 'x',
 * nav.stack.push(...)) is safe across files without any special
 * handling. (Reassigning the exported bindings themselves wouldn't
 * be - that's why push/pop/switchTab mutate in place instead of
 * doing `nav = {...}`.)
 * ------------------------------------------------------------------
 */

import { requestRender } from './renderBus.js';

export const nav = { tab: 'today', stack: [] };

/** Tracks tab-switch order so hardware/gesture back can retrace it (Calendar -> whichever tab you were on before). */
export const tabHistory = ['today'];

nav.top = () => nav.stack[nav.stack.length - 1] || null;

export function switchTab(tab) {
  if (tabHistory[tabHistory.length - 1] !== tab) tabHistory.push(tab);
  nav.tab = tab;
  nav.stack = [];
  requestRender();
}

export function push(screen) {
  nav.stack.push(screen);
  requestRender();
}

export function pop() {
  nav.stack.pop();
  requestRender();
}

export function popToRoot() {
  nav.stack = [];
  requestRender();
}

/* ---------------- going back (iPhone back button + swipe) ----------------
 * The five bottom tabs are top level. Sections opened from Home (Habits, Programs,
 * Food...) are tabs too, but they sit "on top of" the screen you came from, so on
 * iPhone they get a back button and swipe-back that returns to that screen. */
export const BOTTOM_TABS = ['today', 'home', 'workouts', 'runs', 'calendar'];

export function canGoBack() {
  return nav.stack.length > 0 || (!BOTTOM_TABS.includes(nav.tab) && tabHistory.length > 1);
}

/** One step back: the previous pushed screen, or the screen a section was opened from. */
export function goBack() {
  if (nav.stack.length > 0) { pop(); return true; }
  if (!BOTTOM_TABS.includes(nav.tab) && tabHistory.length > 1) {
    tabHistory.pop();
    nav.tab = tabHistory[tabHistory.length - 1];
    nav.stack = [];
    nav.dir = 'back';
    requestRender();
    return true;
  }
  return false;
}
