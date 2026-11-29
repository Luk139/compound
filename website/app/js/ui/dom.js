/**
 * dom.js
 * ------------------------------------------------------------------
 * Every top-level DOM element the app touches, grabbed once here so
 * every other UI file imports the reference instead of re-querying
 * the DOM. If you're wondering "what does this app's HTML actually
 * consist of", this file (alongside index.html) is the map.
 * ------------------------------------------------------------------
 */

export const $app = document.getElementById('app');
export const $title = document.getElementById('topbarTitle');
export const $addBtn = document.getElementById('addBtn');
export const $settingsBtn = document.getElementById('settingsBtn');
export const $homeBtn = document.getElementById('homeBtn');
export const $tabbar = document.getElementById('tabbar');
export const $modalRoot = document.getElementById('modalRoot');
export const $toastRoot = document.getElementById('toastRoot');
