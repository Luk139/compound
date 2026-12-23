/**
 * lookFx.js
 * ------------------------------------------------------------------
 * Hooks the animations (fx.js) and seasonal touches into the app
 * without each screen having to know about them:
 *   - withFx(render): staggered entry when a screen is opened, Today's
 *     count-up, "week done" confetti, snow only on Today.
 *   - a capture-phase click listener: a habit circle that just turned
 *     done gets a pop (+ a burst in Classic or during a season), and a
 *     set tick in a workout gets a small green burst.
 * ------------------------------------------------------------------
 */
import { nav } from '../state/navigation.js';
import { getData, todayStr } from '../data/storage.js';
import * as PinRepo from '../data/pinRepository.js';
import * as ProgramRepo from '../data/programRepository.js';
import { getAppearance, activeSeason, applyAppearance } from '../data/appearance.js';
import * as FX from './fx.js';

let lastKey = '';
const WEEK_KEY = 'compound_weeks_seen';

function checkWeekDone() {
  const id = PinRepo.getPinnedProgramId();
  const p = id ? ProgramRepo.getProgram(id) : null;
  if (!p) return;
  let st; try { st = ProgramRepo.getProgramState(p); } catch (e) { return; }
  let seen = {}; try { seen = JSON.parse(localStorage.getItem(WEEK_KEY) || '{}'); } catch (e) { /* ignore */ }
  const before = seen[id];
  seen[id] = st.finishedCount;
  try { localStorage.setItem(WEEK_KEY, JSON.stringify(seen)); } catch (e) { /* ignore */ }
  if (before == null || st.finishedCount <= before) return;
  const w = p.weeks[st.finishedCount - 1];
  setTimeout(() => {
    FX.confetti();
    FX.banner(st.finished
      ? `<span class="fx-emoji">🏆</span><div><b>${p.name} finished</b><small>Every week is done. Huge.</small></div>`
      : `<span class="fx-emoji">🎉</span><div><b>${(w && w.label) || 'Week'} done</b><small>On to ${(p.weeks[st.currentIndex] || {}).label || 'the next week'}</small></div>`, 3200);
  }, 350);
}

function afterRender(entered) {
  const app = document.getElementById('app');
  const onToday = nav.tab === 'today' && nav.stack.length === 0;
  if (!onToday) FX.snow(false);
  // entry animation only on Today and Home; long lists (Workouts, Runs, ...) just appear
  const onHome = nav.tab === 'home' && nav.stack.length === 0;
  if (entered && app && (onToday || onHome)) FX.stagger((app.querySelector('.home-wrap') || app).children);
  if (onToday) {
    if (entered) {
      const b = document.querySelector('.td-ring b');
      const v = b ? parseInt(b.textContent, 10) : NaN;
      if (!isNaN(v)) FX.countUp(b, v, '%', 900);
      const ring = document.querySelector('.td-ring svg circle:nth-child(2)');
      if (ring && !document.documentElement.classList.contains('no-motion')) {
        const da = ring.getAttribute('stroke-dasharray');
        ring.animate([{ strokeDasharray: `0 ${da.split(' ')[1]}` }, { strokeDasharray: da }], { duration: 900, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    }
    checkWeekDone();
  }
}

export function withFx(fn) {
  return (...args) => {
    const top = nav.stack[nav.stack.length - 1];
    const key = `${nav.tab}|${nav.stack.length}|${top ? top.type + (top.id || '') : ''}`;
    const entered = key !== lastKey;
    lastKey = key;
    const r = fn(...args);
    try { afterRender(entered); } catch (e) { console.error(e); }
    return r;
  };
}

function circleCenter(el) { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }

function onClickCapture(e) {
  const t = e.target;
  // habit circles: Today rows, the Habits week grid, the "log another day" list
  const row = t.closest && t.closest('.habit-today-row, [data-habit], [data-habitcell]');
  const circle = row && (row.classList.contains('hb-c') ? row : row.querySelector('.hb-c'));
  if (circle && !circle.classList.contains('on')) {
    const [x, y] = circleCenter(circle);
    setTimeout(() => {
      const now = document.elementFromPoint(x, y);
      const c = now && now.closest('.hb-c');
      if (!c || !c.classList.contains('on')) return;
      FX.pop(c);
      const season = activeSeason();
      if (season === 'xmas') FX.burst(x, y, [], '❄');
      else if (season === 'nye') FX.burst(x, y, ['#f7c948', '#ffffff']);
      else if (getAppearance().look === 'classic') FX.burst(x, y, FX.WEEK_COLORS);
      if (season === 'nye' && nav.tab === 'today' && !document.querySelector('.habit-today-row[data-due="true"] .hb-c:not(.on)')) {
        setTimeout(() => { FX.fireworks(); FX.banner('<span class="fx-emoji">🎆</span><div><b>All habits done</b><small>on the last day of the year</small></div>', 2800); }, 250);
      }
    }, 30);
    return;
  }
  // workout set tick
  const q = t.closest && t.closest('[data-quick]');
  if (q) {
    const [x, y] = circleCenter(q);
    setTimeout(() => FX.burst(x, y, ['#30d158', '#ffffff']), 30);
  }
}

export function initLookFx() {
  applyAppearance();
  document.addEventListener('click', onClickCapture, true);
  // a new day can start or end a season while the app stays open
  setInterval(applyAppearance, 10 * 60 * 1000);
}
