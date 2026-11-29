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
