/**
 * webLook.js
 * ------------------------------------------------------------------
 * Website side of the Clean / Classic look, accent color, animations
 * and seasonal themes (shared logic: appearance.js and fx.js, the same
 * files the phone uses). app.js calls:
 *   initWebLook({...})        once, with getters for the data
 *   afterWebRender(section)   after every render
 *   renderHomeW()             the Home page (tile grid)
 *   appearanceSettingsHtml() / wireAppearanceSettings()   in Settings
 *   seasonCardW() / triIconW() inside the Today dashboard
 * ------------------------------------------------------------------
 */
import { getAppearance, setAppearance, applyAppearance, PRESETS, activeSeason, seasonFor, yearReviewOpen } from './appearance.js';
import * as FX from './fx.js';

let ctx = null;
let lastKey = '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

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
  challenges: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
  calculator: '<rect x="5" y="2.5" width="14" height="19" rx="3"/><path d="M8.5 7h7M8.5 12h1M14.5 12h1M8.5 16.5h1M14.5 16.5h1"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
export const secIcon = (k, size = '') => `<span class="sec-ic ${size}" style="--c:var(--sec-${k})">${svg(k)}</span>`;
export const triIconW = k => `<span class="sec-ic tri-ic" style="--c:var(--sec-${k})">${svg(k)}</span>`;

export function initWebLook(c) {
  ctx = c;
  applyAppearance();
  document.addEventListener('click', onClickCapture, true);
  setInterval(applyAppearance, 10 * 60 * 1000);
}

// ---------- Home page: tile grid ----------
export function renderHomeW() {
  const b = ctx.getBackup();
  const n = o => Object.keys(o || {}).length || '';
  const today = ctx.today();
  const logs = Object.values(b.habitLogs || {});
  const doneToday = new Set(logs.filter(l => l.date === today).map(l => l.habitId)).size;
  const w = Object.values(b.weightEntries || {}).sort((x, y) => x.date.localeCompare(y.date)).pop();
  const km = Object.values(b.runs || {}).filter(r => (r.date || '').slice(0, 7) === today.slice(0, 7)).reduce((a, r) => a + (parseFloat(r.distance) || 0), 0);
  const food = Object.values(b.foodNotes || {}).find(f => f.date === today);
  const tiles = [
    ['programs', 'Programs', n(b.programs)], ['plans', 'Plans', n(b.plans)], ['workouts', 'Workouts', n(b.workouts)], ['exercises', 'Exercises', n(b.exercises)],
    ['runs', 'Runs', km ? `${km.toFixed(1)} km this month` : n(b.runs)], ['challenges', 'Challenges', ''], ['habits', 'Habits', `${doneToday} done today`], ['food', 'Food', food && food.calories != null ? `${food.calories} kcal` : ''],
    ['journal', 'Journal', n(b.journalEntries)], ['weight', 'Weight', w ? `${w.weightKg} kg` : ''], ['calendar', 'Calendar', ''], ['calculator', 'Calculator', '1RM, plates'],
  ];
  const pid = ctx.currentProgramId();
  const prog = pid ? (b.programs || {})[pid] : null;
  let hero = '';
  if (prog) {
    let st = null; try { st = ctx.programState(prog); } catch (e) { /* ignore */ }
    const total = (prog.weeks || []).length, cur = st ? (st.finished ? total : st.currentIndex + 1) : 1;
    const pct = st && total ? Math.round(st.finishedCount / total * 100) : 0;
    hero = `<div class="lk-hero" data-open="tab:programs">${secIcon('programs', 'lg')}<div class="lk-grow"><small>Current program</small><b>${esc(prog.name)} · ${st && st.finished ? 'Finished' : `Week ${cur} of ${total}`}</b><div class="cl-bar"><i style="width:${pct}%"></i></div></div><span class="lk-go">Open ›</span></div>`;
  }
  return `<div class="lk-page"><div class="lk-head"><h1>Home</h1><p>Everything in one place</p></div>${hero}
    <div class="lk-tiles">${tiles.map(([k, l, v]) => `<div class="lk-tile" data-open="tab:${k}">${secIcon(k, 'lg')}<div class="lk-tl"><b>${l}</b><span>${esc(v)}</span></div></div>`).join('')}</div></div>`;
}

// ---------- Settings: appearance ----------
export function appearanceSettingsHtml() {
  const a = getAppearance();
  const isPreset = PRESETS.some(p => p[1].toLowerCase() === a.accent.toLowerCase());
  return `<div class="w-card lk-ap" id="lkAppearance">
    <div class="modal-sub-title" style="margin-top:0;">Appearance</div>
    <p class="w-dim" style="font-size:13px;margin:4px 0 12px;">Only in this browser. Classic shows colored icons in the sidebar and a tile grid on Home.</p>
    <div class="lk-looks">${['clean', 'classic'].map(l => `<button type="button" class="lk-look ${a.look === l ? 'on' : ''}" data-look="${l}"><span class="ap-mini ap-${l}">${l === 'clean' ? '<i></i><i></i><i></i><i></i><i></i>' : '<i class="h"></i><i></i><i></i><i></i><i></i><i></i><i></i>'}</span>${l === 'clean' ? 'Clean' : 'Classic'}</button>`).join('')}</div>
    <div class="lk-sw">${PRESETS.map(([nm, c]) => `<button type="button" class="ap-dot ${a.accent.toLowerCase() === c.toLowerCase() ? 'on' : ''}" data-c="${c}" style="--dot:${c}" title="${nm}"><i></i><span>${nm}</span></button>`).join('')}
      <label class="ap-dot ap-custom ${isPreset ? '' : 'on'}" style="--dot:${isPreset ? '#888' : a.accent}" title="Custom color"><i></i><span>Custom</span><input type="color" id="lkColor" value="${a.accent}" /></label></div>
    ${a.recent.length ? `<div class="ap-recent"><small>Recent</small>${a.recent.map(c => `<button type="button" class="ap-dot sm" data-c="${c}" style="--dot:${c}"><i></i></button>`).join('')}</div>` : ''}
    <label class="lk-row"><input type="checkbox" id="lkAnim" ${a.animations ? 'checked' : ''} /> Animations</label>
    <label class="lk-row"><input type="checkbox" id="lkSeason" ${a.seasonal ? 'checked' : ''} /> Seasonal themes (Christmas Dec 20 to 26, New Year Dec 31 and Jan 1)${seasonFor() ? ' · on right now' : ''}</label>
  </div>`;
}
export function wireAppearanceSettings(rerender) {
  const box = document.getElementById('lkAppearance');
  if (!box) return;
  box.querySelectorAll('[data-look]').forEach(b => b.onclick = () => { setAppearance({ look: b.dataset.look }); rerender(); });
  box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { setAppearance({ accent: b.dataset.c }); rerender(); });
  const col = box.querySelector('#lkColor');
  col.oninput = () => { document.documentElement.style.setProperty('--accent-text', col.value); document.documentElement.style.setProperty('--habit', col.value); };
  col.onchange = () => { setAppearance({ accent: col.value.toLowerCase() }); rerender(); };
  box.querySelector('#lkAnim').onchange = e => setAppearance({ animations: e.target.checked });
  box.querySelector('#lkSeason').onchange = e => { setAppearance({ seasonal: e.target.checked }); rerender(); };
}

// ---------- seasonal ----------
function yearStats() {
  const b = ctx.getBackup(), today = ctx.today();
  const year = today.slice(5, 7) === '01' ? String(Number(today.slice(0, 4)) - 1) : today.slice(0, 4);
  const inY = x => (x.date || '').startsWith(year);
  const ses = Object.values(b.sessions || {}).filter(inY), runs = Object.values(b.runs || {}).filter(inY);
  const months = Array(12).fill(0);
  [...ses, ...runs].forEach(x => { months[Number(x.date.slice(5, 7)) - 1]++; });
  const days = [...new Set(Object.values(b.habitLogs || {}).map(l => l.date))].filter(d => d.startsWith(year)).sort();
  let best = 0, cur = 0, prev = null;
  days.forEach(ds => { const p = prev && new Date(Date.parse(prev + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10); cur = p === ds ? cur + 1 : 1; best = Math.max(best, cur); prev = ds; });
  const mx = Math.max(...months);
  return { year, sessions: ses.length + runs.length, workouts: ses.length, runKm: Math.round(runs.reduce((a, r) => a + (parseFloat(r.distance) || 0), 0)), bestStreak: best, months, bestMonth: mx ? MONTHS[months.indexOf(mx)] : '-' };
}
function advent() {
  const b = ctx.getBackup(), today = ctx.today(), y = today.slice(0, 4);
  const days = new Set(Object.values(b.habitLogs || {}).map(l => l.date));
  const last = Math.min(24, Number(today.slice(8, 10)));
  let n = 0; for (let i = 1; i <= last; i++) if (days.has(`${y}-12-${String(i).padStart(2, '0')}`)) n++;
  return { done: n, of: last };
}
export function seasonCardW() {
  const s = activeSeason();
  if (s === 'xmas') { const a = advent(); return `<div class="se-card se-xmas w-card"><span class="se-emoji">🎁</span><div><b>Merry training</b><small>Advent streak: ${a.done} of ${a.of} days with a habit done</small></div></div>`; }
  if (s === 'nye') {
    const st = yearStats(), jan = ctx.today().slice(5, 7) === '01';
    return `<div class="se-card se-nye w-card"><div class="se-c">${jan ? `<small>Happy new year</small><div class="se-cd">${Number(st.year) + 1}</div>` : `<small>${Number(st.year) + 1} starts in</small><div class="se-cd" id="seCountdown">--:--:--</div>`}
      <div class="se-stats"><span><b>${st.workouts}</b> workouts</span><span><b>${st.runKm} km</b> run</span><span><b>${st.bestStreak}</b> day streak</span></div>
      <button type="button" class="se-btn" id="seYearBtn">See my year</button></div></div>`;
  }
  if (yearReviewOpen()) { const st = yearStats(); return `<div class="se-card se-year w-card" id="seYearBtn"><span class="se-emoji">📊</span><div><b>Your ${st.year} in training</b><small>${st.sessions} workouts and runs · click to see your year</small></div></div>`; }
  return '';
}
let cdTimer = null;
function wireSeason(onDash) {
  clearInterval(cdTimer);
  FX.snow(onDash && activeSeason() === 'xmas');
  const btn = document.getElementById('seYearBtn');
  if (btn) btn.onclick = () => FX.yearStory(yearStats());
  const cd = document.getElementById('seCountdown');
  if (cd) {
    const tick = () => { if (!cd.isConnected) { clearInterval(cdTimer); return; } const now = new Date(), end = new Date(now.getFullYear() + 1, 0, 1); const s = Math.max(0, Math.floor((end - now) / 1000)); cd.textContent = [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map(v => String(v).padStart(2, '0')).join(':'); };
    tick(); cdTimer = setInterval(tick, 1000);
  }
}

// ---------- after every render ----------
const WEEK_KEY = 'compound_weeks_seen';
function checkWeekDone() {
  const pid = ctx.currentProgramId(), b = ctx.getBackup();
  const p = pid ? (b.programs || {})[pid] : null;
  if (!p) return;
  let st; try { st = ctx.programState(p); } catch (e) { return; }
  let seen = {}; try { seen = JSON.parse(localStorage.getItem(WEEK_KEY) || '{}'); } catch (e) { /* ignore */ }
  const before = seen[pid]; seen[pid] = st.finishedCount;
  try { localStorage.setItem(WEEK_KEY, JSON.stringify(seen)); } catch (e) { /* ignore */ }
  if (before == null || st.finishedCount <= before) return;
  const w = p.weeks[st.finishedCount - 1];
  setTimeout(() => { FX.confetti(); FX.banner(st.finished ? `<span class="fx-emoji">🏆</span><div><b>${esc(p.name)} finished</b><small>Every week is done.</small></div>` : `<span class="fx-emoji">🎉</span><div><b>${esc((w && w.label) || 'Week')} done</b><small>On to ${esc((p.weeks[st.currentIndex] || {}).label || 'the next week')}</small></div>`, 3200); }, 300);
}
export function afterWebRender(section, detail) {
  const key = `${section}|${detail ? JSON.stringify(detail) : ''}`;
  const entered = key !== lastKey; lastKey = key;
  const onDash = section === 'dashboard' && !detail;
  wireSeason(onDash);
  const inner = document.querySelector('#content .content-inner');
  if (entered && inner && !detail && (section === 'dashboard' || section === 'home')) {
    const kids = inner.querySelector('.dash-grid, .lk-tiles') ? [...inner.querySelectorAll('.dash-head, .se-card, .dash-card, .lk-hero, .lk-tile')] : [...inner.children];
    FX.stagger(kids, 35);
  }
  if (onDash) {
    if (entered) { const big = document.querySelector('.dash-pct .big'); const v = big ? parseInt(big.textContent, 10) : NaN; if (!isNaN(v)) FX.countUp(big, v, '%', 900); }
    checkWeekDone();
  }
}

// ---------- habit tick: pop + burst ----------
function onClickCapture(e) {
  const el = e.target.closest && e.target.closest('[data-action^="toggle-habit"]');
  if (!el) return;
  const c = el.matches('.w-circ, .dash-ck') ? el : el.querySelector('.w-circ, .dash-ck');
  if (!c || c.classList.contains('on') || c.classList.contains('done')) return;
  const r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  setTimeout(() => {
    const now = document.elementFromPoint(x, y);
    const n = now && now.closest('.w-circ, .dash-ck');
    if (!n || !(n.classList.contains('on') || n.classList.contains('done'))) return;
    FX.pop(n);
    const s = activeSeason();
    if (s === 'xmas') FX.burst(x, y, [], '❄');
    else if (s === 'nye') FX.burst(x, y, ['#f7c948', '#ffffff']);
    else if (getAppearance().look === 'classic') FX.burst(x, y, FX.WEEK_COLORS);
    if (s === 'nye' && !document.querySelector('.dash-habit:not(.nd) .dash-ck:not(.on)') && document.querySelector('.dash-habit')) {
      setTimeout(() => { FX.fireworks(); FX.banner('<span class="fx-emoji">🎆</span><div><b>All habits done</b><small>on the last day of the year</small></div>', 2800); }, 250);
    }
  }, 40);
}
