/**
 * seasonal.js
 * ------------------------------------------------------------------
 * Christmas / New Year extras for the Today screen and the "Your year"
 * story. Which season is on comes from data/appearance.js (dates +
 * the "Seasonal themes" switch in Settings).
 * ------------------------------------------------------------------
 */
import { getData, todayStr } from '../data/storage.js';
import { activeSeason, yearReviewOpen } from '../data/appearance.js';
import * as FX from './fx.js';
import { esc } from './helpers.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const addDays = (ds, n) => { const d = new Date(ds + 'T00:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

function habitDays(d) { return new Set(Object.values(d.habitLogs || {}).map(l => l.date)); }

/** Days from Dec 1 to today (max Dec 24) with at least one habit done. */
export function adventStreak(d = getData(), today = todayStr()) {
  const y = today.slice(0, 4), days = habitDays(d);
  const last = Math.min(24, Number(today.slice(8, 10)));
  let n = 0;
  for (let i = 1; i <= last; i++) if (days.has(`${y}-12-${String(i).padStart(2, '0')}`)) n++;
  return { done: n, of: last };
}

/** Numbers for the year card and the story. In January it looks back at the year that just ended. */
export function yearStats(d = getData(), today = todayStr()) {
  const year = today.slice(5, 7) === '01' ? String(Number(today.slice(0, 4)) - 1) : today.slice(0, 4);
  const inY = x => (x.date || '').startsWith(year);
  const sessions = Object.values(d.sessions || {}).filter(inY);
  const runs = Object.values(d.runs || {}).filter(inY);
  const months = Array(12).fill(0);
  [...sessions, ...runs].forEach(x => { months[Number(x.date.slice(5, 7)) - 1]++; });
  const days = [...habitDays(d)].filter(ds => ds.startsWith(year)).sort();
  let best = 0, cur = 0, prev = null;
  days.forEach(ds => { cur = prev && addDays(prev, 1) === ds ? cur + 1 : 1; best = Math.max(best, cur); prev = ds; });
  const bm = months.indexOf(Math.max(...months));
  return {
    year, sessions: sessions.length + runs.length, workouts: sessions.length,
    runKm: Math.round(runs.reduce((a, r) => a + (Number(r.distance) || 0), 0)),
    bestStreak: best, months, bestMonth: Math.max(...months) ? MONTHS[bm] : '-',
  };
}

let cdTimer = null;
/** HTML for the card under the Today title (or ''). Call wireSeasonCard() after rendering. */
export function seasonCard() {
  const s = activeSeason();
  const today = todayStr();
  if (s === 'xmas') {
    const a = adventStreak();
    return `<div class="g-card se-card se-xmas"><span class="se-emoji">🎁</span><div class="g-grow"><b>Merry training</b><small>Advent streak: ${a.done} of ${a.of} days with a habit done</small></div></div>`;
  }
  if (s === 'nye') {
    const st = yearStats();
    const jan = today.slice(5, 7) === '01';
    return `<div class="g-card se-card se-nye"><div class="se-c">${jan ? `<small>Happy new year</small><div class="se-cd">${esc(String(Number(st.year) + 1))}</div>` : `<small>${Number(st.year) + 1} starts in</small><div class="se-cd" id="seCountdown">--:--:--</div>`}
      <div class="se-stats"><span><b>${st.workouts}</b> workouts</span><span><b>${st.runKm} km</b> run</span><span><b>${st.bestStreak}</b> day streak</span></div>
      <button type="button" class="g-pill se-btn" id="seYearBtn">See my year</button></div></div>`;
  }
  if (yearReviewOpen()) {
    const st = yearStats();
    return `<div class="g-card se-card se-year tap" id="seYearBtn"><span class="se-emoji">📊</span><div class="g-grow"><b>Your ${esc(st.year)} in training</b><small>${st.sessions} workouts and runs · tap to see your year</small></div><span class="g-chev">›</span></div>`;
  }
  return '';
}

export function wireSeasonCard() {
  clearInterval(cdTimer);
  const btn = document.getElementById('seYearBtn');
  if (btn) btn.onclick = () => FX.yearStory(yearStats());
  const cd = document.getElementById('seCountdown');
  if (cd) {
    const tick = () => {
      if (!cd.isConnected) { clearInterval(cdTimer); return; }
      const now = new Date(), end = new Date(now.getFullYear() + 1, 0, 1);
      const s = Math.max(0, Math.floor((end - now) / 1000));
      cd.textContent = [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map(v => String(v).padStart(2, '0')).join(':');
    };
    tick(); cdTimer = setInterval(tick, 1000);
  }
  FX.snow(activeSeason() === 'xmas');
}
