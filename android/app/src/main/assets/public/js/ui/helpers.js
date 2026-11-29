/**
 * helpers.js
 * ------------------------------------------------------------------
 * Small, generic UI building blocks used across every screen:
 * icons, HTML-escaping, the modal system, toasts, the top bar, and
 * a few shared formatting/wiring functions. None of this is
 * feature-specific - if a function here started needing to know
 * about workouts or plans specifically, it'd belong in that
 * screen's file instead.
 * ------------------------------------------------------------------
 */

import { nav, tabHistory, canGoBack, goBack } from '../state/navigation.js';
import { $title, $addBtn, $modalRoot, $toastRoot } from './dom.js';
import { listExercises } from '../data/exerciseRepository.js';
import { VALID_COLORS } from '../models/colors.js';

// ---------------- icons ----------------

const ICON = {
  back: '<path d="M15 18l-6-6 6-6"/>',
  edit: '<path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M4 12l6 6L20 6"/>',
  play: '<path d="M7 4l13 8-13 8V4z"/>',
  up: '<path d="M5 15l7-7 7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  download: '<path d="M12 3v13M7 12l5 5 5-5M4 21h16"/>',
  upload: '<path d="M12 21V8M7 12l5-5 5 5M4 3h16"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
};

export function icon(name, extraClass) {
  return `<svg class="${extraClass || ''}" viewBox="0 0 24 24">${ICON[name]}</svg>`;
}

// ---------------- color tags ----------------

export const COLORS = VALID_COLORS;
export const COLOR_NAMES = { rust: 'Rust', gold: 'Gold', blue: 'Blue', plum: 'Plum', teal: 'Teal', green: 'Green' };

export function colorChipClass(c) { return 'c-' + (c || 'rust'); }

// ---------------- text ----------------

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function formatDateLong(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

/** Formats a logged set for display - weight is optional (bodyweight moves like pull-ups don't need it). */
export function formatSet(s) {
  const reps = esc(s.reps);
  if (s.weight === '' || s.weight === undefined || s.weight === null) return `${reps} reps`;
  return `${reps} × ${esc(s.weight)}kg`;
}

/** Formats a PR (weight 0 means every logged set was bodyweight-only, e.g. pull-ups with no added weight). */
export function formatPR(pr) {
  if (pr.weight > 0) return `${pr.weight}kg × ${pr.reps}`;
  return `${pr.reps} reps`;
}

export function emptyState(title, sub) {
  return `<div class="empty">${icon('plus')}<h3 style="text-transform:none;font-size:16px;color:var(--text-dim);margin-bottom:6px;">${esc(title)}</h3><p>${esc(sub)}</p></div>`;
}

// ---------------- toast ----------------

export function toast(msg, action = null) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  if (action) {
    // optional button, e.g. { label: 'Undo', onClick } - stays up longer so there's time to tap it
    const b = document.createElement('button');
    b.className = 'toast-action';
    b.textContent = action.label;
    b.onclick = () => { el.remove(); action.onClick(); };
    el.appendChild(b);
  }
  $toastRoot.appendChild(el);
  setTimeout(() => el.remove(), action ? 5000 : 1800);
}

/**
 * A small "i" button that reveals a line of explanatory text on tap, instead of that text always
 * sitting on screen. Markup only - call wireInfoToggles(root) once after rendering (same pattern
 * as every other interactive element in this codebase: querySelector + wire after render, not an
 * inline onclick attribute).
 */
let infoToggleCounter = 0;
export function infoToggle(text) {
  const id = `info-toggle-${infoToggleCounter++}`;
  return `<button type="button" class="info-btn" data-info-toggle="${id}" aria-label="More info">i</button><p class="info-text" id="${id}" hidden>${text}</p>`;
}

/** Wires every infoToggle() button found within `root` (a modal's root element, or document). */
export function wireInfoToggles(root) {
  root.querySelectorAll('[data-info-toggle]').forEach(btn => {
    btn.onclick = () => {
      const el = document.getElementById(btn.dataset.infoToggle);
      if (el) el.hidden = !el.hidden;
    };
  });
}

/**
 * Wraps an async button action with a visible loading state: disables the button, swaps its
 * text for a spinner + label, runs the action, then restores the button's original content
 * whether it succeeded or threw. Use for anything that isn't instant - export/import, cloud
 * sync, sign-in - so there's always visible feedback that something is happening.
 */
export async function withLoading(button, loadingLabel, action) {
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `<span class="btn-spinner"></span>${loadingLabel}`;
  try {
    return await action();
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
}

// ---------------- modal ----------------

export function closeModal() {
  $modalRoot.hidden = true;
  $modalRoot.innerHTML = '';
}

export function openModal(html) {
  $modalRoot.innerHTML = `<div class="modal-backdrop" style="position:absolute;inset:0;"></div><div class="modal-sheet">${html}</div>`;
  $modalRoot.hidden = false;
  $modalRoot.querySelector('.modal-backdrop').addEventListener('click', closeModal);
  if (document.documentElement.classList.contains('ios')) moveActionsIntoSheetHeader($modalRoot.querySelector('.modal-sheet'));
  return $modalRoot;
}

/** iPhone sheets: "Cancel · Title · Save" at the top instead of two buttons at the bottom.
 *  Only for the usual Cancel + primary pair; the same buttons (and their handlers) are moved. */
function moveActionsIntoSheetHeader(sheet) {
  const h2 = sheet.querySelector(':scope > h2');
  const actions = sheet.querySelector(':scope > .modal-actions');
  if (!h2 || !actions) return;
  const btns = [...actions.querySelectorAll(':scope > button')];
  if (btns.length !== 2 || !btns[1].classList.contains('primary')) return;
  const [left, right] = btns;
  left.className = 'sheet-btn';
  right.className = 'sheet-btn strong';
  right.textContent = right.textContent.trim();
  const head = document.createElement('div');
  head.className = 'sheet-head';
  head.append(left, h2, right);
  sheet.prepend(head);
  actions.remove();
}

/** The one delete / remove / discard button used everywhere: trash icon, plus the label when
 *  there's room (iconOnly for tight rows). Same look as the website's delBtn(). */
export function delBtn(label, attrs = '', { iconOnly = false, block = false } = {}) {
  const cls = 'del-btn' + (iconOnly ? ' icon-only' : '') + (block ? ' block' : '');
  const aria = iconOnly ? ` aria-label="${esc(label)}" title="${esc(label)}"` : '';
  return `<button type="button" class="${cls}"${aria} ${attrs}>${icon('trash')}${iconOnly ? '' : `<span>${esc(label)}</span>`}</button>`;
}

export function confirmModal(title, message, confirmLabel, safe = false) {
  return new Promise((resolve) => {
    const root = openModal(`
      <h2>${esc(title)}</h2>
      <p style="color:var(--text-dim);font-size:14px;line-height:1.5;margin-bottom:16px;">${esc(message)}</p>
      <div class="modal-actions">
        <button class="btn secondary" id="cfCancel">Cancel</button>
        ${safe
          ? `<button class="btn primary" id="cfOk">${esc(confirmLabel || 'OK')}</button>`
          : /^(Delete|Remove|Discard)/.test(confirmLabel || 'Delete')
            ? delBtn(confirmLabel || 'Delete', 'id="cfOk"')
            : `<button class="btn danger" id="cfOk" style="background:var(--danger);color:#1a0d05;">${esc(confirmLabel)}</button>`}
      </div>
    `);
    root.querySelector('#cfCancel').onclick = () => { closeModal(); resolve(false); };
    root.querySelector('#cfOk').onclick = () => { closeModal(); resolve(true); };
  });
}

// ---------------- top bar ----------------

/** iPhone large title ("Habits" big at the top, moves into the bar when you scroll).
 *  Call right after setTopbar() and put the returned markup at the top of the screen.
 *  On Android it returns nothing and the normal bar title stays. */
export function largeTitle(title, sub = '') {
  if (!document.documentElement.classList.contains('ios')) return '';
  $title.dataset.large = title;
  $title.textContent = '';
  return `<div class="large-title"><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;
}

// Remembers each screen's title so the iPhone back button can say where it goes ("‹ Home").
const titleMemory = {};
const TAB_TITLES = { today: 'Today', home: 'Home', workouts: 'Workouts', runs: 'Runs', calendar: 'Calendar' };

export function setTopbar({ title, back, action }) {
  $title.textContent = title;
  delete $title.dataset.large;
  const ios = document.documentElement.classList.contains('ios');
  titleMemory[`${nav.tab}:${nav.stack.length}`] = title;
  // On iPhone every screen you can leave gets a back button, even the sections opened from Home
  if (!back && ios && canGoBack()) back = goBack;
  // back button
  let $back = document.getElementById('backBtn');
  if (back) {
    if (!$back) {
      $back = document.createElement('button');
      $back.id = 'backBtn';
      $back.className = 'icon-btn ghost';
      $back.style.marginRight = '8px';
      $title.parentElement.insertBefore($back, $title);
    }
    if (ios) {
      let label = nav.stack.length > 0
        ? titleMemory[`${nav.tab}:${nav.stack.length - 1}`]
        : (titleMemory[`${tabHistory[tabHistory.length - 2]}:0`] || TAB_TITLES[tabHistory[tabHistory.length - 2]]);
      if (!label || label.length > 12) label = 'Back';
      $back.innerHTML = icon('back') + `<span>${esc(label)}</span>`;
      $back.setAttribute('aria-label', `Back to ${label}`);
    } else {
      $back.innerHTML = icon('back');
    }
    $back.onclick = back;
    $back.style.display = '';
  } else if ($back) {
    $back.style.display = 'none';
  }
  // action (add) button
  if (action) {
    $addBtn.style.visibility = 'visible';
    $addBtn.onclick = action;
    $addBtn.innerHTML = icon('plus');
  } else {
    $addBtn.style.visibility = 'hidden';
    $addBtn.onclick = null;
  }
}

// ---------------- shared widget wiring ----------------

/** Toggles a `.checked` class on `.check-row` elements to match their checkbox - visual state only. */
export function wireCheckRows(root) {
  root.querySelectorAll('.check-row').forEach(row => {
    const cb = row.querySelector('input');
    const sync = () => row.classList.toggle('checked', cb.checked);
    cb.addEventListener('change', sync);
    sync();
  });
}

/** Live-filters a `.check-row` list as the user types into a search/quick-add input. */
export function wireExerciseSearch(root, inputSel, listSel) {
  const input = root.querySelector(inputSel);
  if (!input) return;
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    root.querySelectorAll(listSel + ' .check-row').forEach(row => {
      const nameEl = row.querySelector('.cr-name');
      const name = nameEl ? nameEl.textContent.toLowerCase() : '';
      row.style.display = (!q || name.includes(q)) ? '' : 'none';
    });
  });
}

/** Case-insensitive exact-name lookup, used to dedupe before creating a new exercise. */
export function findExistingExercise(name) {
  const q = name.trim().toLowerCase();
  if (!q) return null;
  return listExercises().find(x => x.name.trim().toLowerCase() === q) || null;
}

export { MONTH_NAMES };
