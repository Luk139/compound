/**
 * screens/home.js
 * ------------------------------------------------------------------
 * The management dashboard for everything that isn't in the bottom
 * tab bar (Today, Habits, Food, Calendar) - Programs, Plans,
 * Workouts, Exercises, Runs, and Weight. Tapping a tile switches to
 * that tab (or pushes Weight's screen, since it has no tab of its
 * own), so the tab bar's own active state stays in sync where
 * relevant.
 *
 * Icons here reuse the same SVG markup as the other places these
 * sections appear (color chips, calendar dots) - kept in sync
 * deliberately rather than inventing a second icon set for the same
 * things.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { setTopbar, esc } from '../helpers.js';
import { switchTab, push } from '../../state/navigation.js';
import { getData, todayStr } from '../../data/storage.js';
import { CHALLENGES } from '../../data/challenges.js';
import { listHabits } from '../../data/habitRepository.js';
import { openSettingsModal } from './settings.js';
import { getAppearance } from '../../data/appearance.js';
import * as PinRepo from '../../data/pinRepository.js';
import * as ProgramRepo from '../../data/programRepository.js';

const ICONS = {
  programs: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
  plans: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  workouts: '<path d="M2.5 12h2M19.5 12h2M6 12h12M6 8v8M18 8v8"/>',
  exercises: '<path d="M12 2v6M12 16v6M5 9l7 3 7-3M5 15l7-3 7 3"/>',
  runs: '<path d="M2 15h3l2-6 3 11 2.5-9 2 5H21"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  food: '<path d="M4 12h16a8 6 0 0 1-16 0z"/><path d="M9 12V8M12 12V6M15 12V8"/>',
  habits: '<path d="M4 6l1.5 1.5L8 5"/><path d="M11 6h9"/><path d="M4 12l1.5 1.5L8 11"/><path d="M11 12h9"/><path d="M4 18l1.5 1.5L8 16"/><path d="M11 18h9"/>',
  weight: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="10.5" r="2.5"/><path d="M9 16.5h6"/>',
  journal: '<path d="M5 4h11a2 2 0 0 1 2 2v14l-3-2-3 2-3-2-3 2V6a2 2 0 0 1 2-2z"/><path d="M8 8h6M8 11h6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  challenges: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
};

// Each tile gets its own accent, matching the section's color elsewhere in the app (Workouts'
// color chips, the Calendar's dots) - a single hardcoded color for every icon was the actual bug
// behind "the home screen is still in rust" no matter which tile you looked at.
const ICON_COLORS = {
  programs: 'rust', plans: 'gold', workouts: 'blue', exercises: 'plum', runs: 'teal',
  calendar: 'green', food: 'wk3', habits: 'habit', weight: 'wk2', journal: 'wk4', challenges: 'wk5',
};

const GROUPS = [
  { label: 'Training', items: [
    { label: 'Programs', kind: 'tab', target: 'programs', count: d => { const p = d.pinnedProgramId && (d.programs || {})[d.pinnedProgramId]; return p ? esc(p.name) : Object.keys(d.programs || {}).length; } },
    { label: 'Plans', kind: 'tab', target: 'plans', count: d => Object.keys(d.plans || {}).length },
    { label: 'Exercises', kind: 'tab', target: 'exercises', count: d => Object.keys(d.exercises || {}).length },
    { label: 'Challenges', kind: 'tab', target: 'challenges', count: () => CHALLENGES.length },
  ] },
  { label: 'Daily', items: [
    { label: 'Habits', kind: 'tab', target: 'habits', count: d => { const ids = listHabits().map(h => h.id); if (!ids.length) return ''; const done = new Set(Object.values(d.habitLogs || {}).filter(l => l.date === todayStr()).map(l => l.habitId)); return `${ids.filter(id => done.has(id)).length} of ${ids.length} today`; } },
    { label: 'Food', kind: 'tab', target: 'food', count: d => { const n = Object.values(d.foodNotes || {}).filter(f => f.date === todayStr()).length; return n ? `${n} today` : ''; } },
    { label: 'Journal', kind: 'tab', target: 'journal', count: d => { const n = Object.keys(d.journalEntries || {}).length; return n ? `${n} ${n === 1 ? 'entry' : 'entries'}` : ''; } },
  ] },
  { label: 'Body', items: [
    { label: 'Weight', kind: 'push', target: 'weightRoot', count: d => { const e = Object.values(d.weightEntries || {}).sort((a, b) => (a.date < b.date ? 1 : -1))[0]; return e ? `${e.weightKg ?? e.weight} kg` : ''; } },
  ] },
  { label: 'Account', items: [
    { label: 'Settings, sync and backup', kind: 'settings', target: 'settings', count: () => '' },
  ] },
];

const svgIcon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;

/** Classic look: the old tile grid with colored icons, plus the current program on top. */
function renderClassicHome(d) {
  const count = (label) => { for (const g of GROUPS) for (const it of g.items) if (it.label === label) { const c = it.count(d); return c === 0 ? '' : c; } return ''; };
  const tiles = [
    ['programs', 'Programs', 'tab', 'programs', Object.keys(d.programs || {}).length || ''],
    ['plans', 'Plans', 'tab', 'plans', count('Plans')],
    ['workouts', 'Workouts', 'tab', 'workouts', Object.keys(d.workouts || {}).length || ''],
    ['exercises', 'Exercises', 'tab', 'exercises', count('Exercises')],
    ['runs', 'Runs', 'tab', 'runs', Object.keys(d.runs || {}).length || ''],
    ['challenges', 'Challenges', 'tab', 'challenges', count('Challenges')],
    ['habits', 'Habits', 'tab', 'habits', count('Habits').replace(' today', '')],
    ['food', 'Food', 'tab', 'food', count('Food')],
    ['journal', 'Journal', 'tab', 'journal', count('Journal').replace(/ entr(y|ies)/, '')],
    ['weight', 'Weight', 'push', 'weightRoot', count('Weight')],
    ['calendar', 'Calendar', 'tab', 'calendar', ''],
    ['settings', 'Settings', 'settings', 'settings', ''],
  ];
  const pid = PinRepo.getPinnedProgramId();
  const prog = pid ? (d.programs || {})[pid] : null;
  let hero = '';
  if (prog) {
    let st = null; try { st = ProgramRepo.getProgramState(prog); } catch (e) { /* ignore */ }
    const n = prog.weeks.length, cur = st ? (st.finished ? n : st.currentIndex + 1) : 1;
    const pct = st && n ? Math.round(st.finishedCount / n * 100) : 0;
    hero = `<div class="g-card cl-hero tap" data-kind="program" data-target="${prog.id}">
      <span class="sec-ic" style="--c:var(--sec-programs)">${svgIcon('programs')}</span>
      <div class="g-grow"><small>Current program</small><b>${esc(prog.name)}</b><small>${st && st.finished ? 'Finished' : `Week ${cur} of ${n}`}</small>
      <div class="cl-bar"><i style="width:${pct}%"></i></div></div><span class="g-chev">›</span></div>`;
  }
  $app.innerHTML = `<div class="home-wrap">${hero}<div class="cl-grid">${tiles.map(([k, l, kind, target, c]) => `
    <div class="cl-tile tap" data-kind="${kind}" data-target="${target}">
      <span class="sec-ic" style="--c:var(--sec-${k})">${svgIcon(k)}</span>
      <div class="cl-tl"><b>${l}</b><span>${c}</span></div>
    </div>`).join('')}</div></div>`;
}

export function renderHomeRoot() {
  setTopbar({ title: 'Home' });
  const d = getData();
  if (getAppearance().look === 'classic') {
    renderClassicHome(d);
    $app.querySelectorAll('[data-target]').forEach(el => el.addEventListener('click', () => {
      const k = el.dataset.kind;
      if (k === 'tab') switchTab(el.dataset.target);
      else if (k === 'settings') openSettingsModal();
      else if (k === 'program') push({ type: 'programDetail', id: el.dataset.target });
      else push({ type: el.dataset.target });
    }));
    return;
  }
  $app.innerHTML = '<div class="home-wrap">' + GROUPS.map(g => `
    <div class="section-label">${g.label}</div>
    ${g.items.map(it => {
      const c = it.count(d);
      return `<div class="list-row card-tap" data-kind="${it.kind}" data-target="${it.target}">
        <span class="list-row-label">${it.label}</span>
        <span class="list-row-meta">${c === 0 ? '' : c}<span class="list-row-chev">›</span></span>
      </div>`;
    }).join('')}
  `).join('') + '</div>';
  $app.querySelectorAll('[data-target]').forEach(el => {
    el.addEventListener('click', () => {
      if (el.dataset.kind === 'tab') switchTab(el.dataset.target);
      else if (el.dataset.kind === 'settings') openSettingsModal();
      else push({ type: el.dataset.target });
    });
  });
}
