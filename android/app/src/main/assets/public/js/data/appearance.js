/**
 * appearance.js
 * ------------------------------------------------------------------
 * Per-device look settings: Home look (clean / classic), accent color,
 * animations on/off and seasonal themes on/off. Stored in localStorage
 * only (never synced), so Ben can run Classic in orange while your
 * phone stays Clean in violet.
 *
 * Pure DOM + localStorage, no imports, so the exact same file runs on
 * the phone (www/js/data) and the website (website/js).
 * GENERATED COPY in both places - edit both together.
 * ------------------------------------------------------------------
 */

const KEY = 'compound_appearance';
export const DEFAULT_ACCENT = '#b98bff';
export const PRESETS = [
  ['Violet', '#b98bff'], ['Blue', '#0a84ff'], ['Teal', '#30b0c7'], ['Green', '#30d158'],
  ['Orange', '#ff9f0a'], ['Pink', '#ff375f'], ['Red', '#ff453a'],
];
const SEASON_ACCENT = { xmas: '#ff5a52', nye: '#f7c948' };

export function getAppearance() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { v = {}; }
  return {
    look: v.look === 'classic' ? 'classic' : 'clean',
    accent: typeof v.accent === 'string' && /^#[0-9a-f]{6}$/i.test(v.accent) ? v.accent : DEFAULT_ACCENT,
    seasonal: v.seasonal !== false,
    animations: v.animations !== false,
    recent: Array.isArray(v.recent) ? v.recent.slice(0, 5) : [],
  };
}

export function setAppearance(patch) {
  const next = { ...getAppearance(), ...patch };
  if (patch.accent && !PRESETS.some(p => p[1].toLowerCase() === patch.accent.toLowerCase())) {
    next.recent = [patch.accent, ...next.recent.filter(c => c.toLowerCase() !== patch.accent.toLowerCase())].slice(0, 5);
  }
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
  applyAppearance();
  return next;
}

/** 'xmas' Dec 20-26, 'nye' Dec 31 + Jan 1, else null. */
export function seasonFor(d = new Date()) {
  const m = d.getMonth() + 1, day = d.getDate();
  if (m === 12 && day >= 20 && day <= 26) return 'xmas';
  if ((m === 12 && day === 31) || (m === 1 && day === 1)) return 'nye';
  return null;
}

/** The season that is actually on (null if the user switched seasonal themes off). */
export function activeSeason(d = new Date()) {
  return getAppearance().seasonal ? seasonFor(d) : null;
}

/** "Your year" is offered from Dec 27 to Jan 7 (and during New Year). */
export function yearReviewOpen(d = new Date()) {
  const m = d.getMonth() + 1, day = d.getDate();
  return (m === 12 && day >= 27) || (m === 1 && day <= 7);
}

export function motionOK() {
  if (!getAppearance().animations) return false;
  try { return !window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return true; }
}

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

/** The accent that is used right now: a season only recolors the app if the user kept the default violet. */
export function effectiveAccent() {
  const a = getAppearance();
  const s = activeSeason();
  if (s && a.accent.toLowerCase() === DEFAULT_ACCENT) return SEASON_ACCENT[s];
  return a.accent;
}

/** Writes look / accent / season onto <html>: data-look, data-season and the accent CSS variables. */
export function applyAppearance(root = document.documentElement) {
  const a = getAppearance();
  const s = activeSeason();
  const acc = effectiveAccent();
  const [r, g, b] = hexToRgb(acc);
  root.dataset.look = a.look;
  if (s) root.dataset.season = s; else delete root.dataset.season;
  root.classList.toggle('no-motion', !motionOK());
  if (acc.toLowerCase() === DEFAULT_ACCENT) {
    ['--accent-text', '--habit', '--accent', '--accent-rgb', '--accent-soft'].forEach(v => root.style.removeProperty(v));
  } else {
    root.style.setProperty('--accent-text', acc);
    root.style.setProperty('--habit', acc);
    root.style.setProperty('--accent', acc);
    root.style.setProperty('--accent-rgb', `${r},${g},${b}`);
    root.style.setProperty('--accent-soft', `rgba(${r},${g},${b},.22)`);
  }
  try { window.dispatchEvent(new CustomEvent('compound:appearance', { detail: a })); } catch (e) { /* ignore */ }
}
