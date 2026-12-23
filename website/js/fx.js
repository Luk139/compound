/**
 * fx.js
 * ------------------------------------------------------------------
 * Small animations: habit-tick pop + burst, count-ups, staggered entry,
 * confetti, fireworks, toasts, snowfall and the "Your year" story.
 * Everything is skipped when <html class="no-motion"> (animations off in
 * Settings, or the phone's "Reduce motion"), so the app never waits on them.
 *
 * Pure DOM, no imports, so the same file runs on the phone (www/js/ui)
 * and the website (website/js). GENERATED COPY - edit both together.
 * ------------------------------------------------------------------
 */

export const WEEK_COLORS = ['#a07cf5', '#6a9cf0', '#4cc4c8', '#ec80b0', '#4cd1a0'];
const on = () => !document.documentElement.classList.contains('no-motion');

let layer = null;
function L() {
  if (!layer || !layer.isConnected) { layer = document.createElement('div'); layer.id = 'fxLayer'; document.body.appendChild(layer); }
  return layer;
}

/** Little particles flying out of a point (x/y in viewport px). char = '❄' etc. instead of dots. */
export function burst(x, y, colors, char) {
  if (!on()) return;
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.283 + Math.random() * .3, d = 26 + Math.random() * 22;
    const p = document.createElement('div');
    p.className = 'fx-p';
    if (char) { p.textContent = char; p.style.cssText = `left:${x - 6}px;top:${y - 8}px;font-size:${10 + Math.random() * 6}px`; }
    else p.style.cssText = `left:${x - 3.5}px;top:${y - 3.5}px;width:7px;height:7px;border-radius:50%;background:${colors[i % colors.length]}`;
    L().appendChild(p);
    const anim = p.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(.3)`, opacity: 0 }],
      { duration: 620 + Math.random() * 160, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
    anim.onfinish = () => p.remove();
  }
}

export function pop(el) {
  if (!on() || !el) return;
  el.animate([{ transform: 'scale(.55)' }, { transform: 'scale(1.28)', offset: .6 }, { transform: 'scale(1)' }], { duration: 450, easing: 'cubic-bezier(.3,1.7,.5,1)' });
}

/** Counts the number inside el up from 0 to `to`. */
export function countUp(el, to, suffix = '', ms = 900) {
  if (!el) return;
  if (!on()) { el.textContent = to + suffix; return; }
  const t0 = performance.now();
  (function f() {
    const k = Math.min(1, (performance.now() - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(to * e) + suffix;
    if (k < 1) requestAnimationFrame(f);
  })();
}

/** Cards rise in one after another. */
export function stagger(els, gap = 45) {
  if (!on()) return;
  [...els].slice(0, 14).forEach((e, i) => e.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
    { duration: 420, delay: i * gap, easing: 'cubic-bezier(.2,.9,.3,1.1)', fill: 'backwards' }));
}

function canvas() {
  const c = document.createElement('canvas');
  const w = innerWidth, h = innerHeight, r = Math.min(2, window.devicePixelRatio || 1);
  c.width = w * r; c.height = h * r; c.className = 'fx-canvas';
  L().appendChild(c);
  const g = c.getContext('2d'); g.scale(r, r);
  return [c, g, w, h];
}

export function confetti(colors = WEEK_COLORS) {
  if (!on()) return;
  const [c, g, w, h] = canvas();
  const ps = Array.from({ length: 110 }, (_, i) => ({ x: w / 2, y: h * .42, vx: (Math.random() - .5) * 14, vy: -Math.random() * 13 - 4, c: colors[i % colors.length], r: Math.random() * 6, vr: (Math.random() - .5) * .3, l: 120 }));
  (function t() {
    g.clearRect(0, 0, w, h); let n = 0;
    ps.forEach(p => { if (p.l-- <= 0) return; n++; p.x += p.vx; p.y += p.vy; p.vy += .32; p.vx *= .985; p.r += p.vr;
      g.save(); g.globalAlpha = Math.min(1, p.l / 30); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-4, -6, 8, 12); g.restore(); });
    n ? requestAnimationFrame(t) : c.remove();
  })();
}

export function fireworks() {
  if (!on()) return;
  const [c, g, w, h] = canvas();
  const cols = ['#f7c948', '#ffffff', '#ab8af9', '#f494c0', '#69dfb6', '#80aef9'];
  const ps = [];
  [[.25, .22, 0], [.72, .16, 18], [.5, .3, 36], [.3, .12, 55], [.78, .28, 70]].forEach(([fx, fy, d], b) => {
    for (let i = 0; i < 48; i++) { const a = i / 48 * 6.283, s = 2 + Math.random() * 2.2; ps.push({ x: w * fx, y: h * fy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, c: cols[(i + b) % cols.length], l: 75 + Math.random() * 25, d }); }
  });
  let f = 0;
  (function t() {
    g.clearRect(0, 0, w, h); let n = 0;
    ps.forEach(p => { if (f < p.d) { n++; return; } if (p.l-- <= 0) return; n++; p.x += p.vx; p.y += p.vy; p.vy += .045; p.vx *= .985;
      g.globalAlpha = Math.min(1, p.l / 25); g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, 1.9, 0, 7); g.fill(); });
    f++; n ? requestAnimationFrame(t) : c.remove();
  })();
}

/** Banner that drops in from the top for a moment. */
export function banner(html, ms = 2800) {
  const t = document.createElement('div');
  t.className = 'fx-banner';
  t.innerHTML = html;
  document.body.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('on')));
  setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 600); }, ms);
}

/** Light snowfall over the page (on = false removes it). */
export function snow(show) {
  let s = document.getElementById('fxSnow');
  if (!show || !on()) { if (s) s.remove(); return; }
  if (s) return;
  s = document.createElement('div'); s.id = 'fxSnow';
  s.innerHTML = Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37) % 100}%;font-size:${7 + (i * 7) % 9}px;animation-duration:${7 + (i * 13) % 6}s;animation-delay:-${(i * 17) % 9}s;opacity:${.35 + ((i * 11) % 5) / 10}">❄</i>`).join('');
  document.body.appendChild(s);
}

/**
 * Full-screen "Your year" story. stats = { year, sessions, runKm, bestStreak, bestMonth, months:[12 numbers] }.
 * Tap to close.
 */
export function yearStory(st) {
  const bars = [0, 1, 2, 3, 4].map(i => st.months.slice(i * 12 / 5 | 0, (i + 1) * 12 / 5 | 0).reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...bars);
  const cols = ['#ab8af9', '#80aef9', '#67d5d8', '#f494c0', '#69dfb6'];
  const s = document.createElement('div');
  s.className = 'fx-story';
  s.innerHTML = `<small>Compound · ${st.year}</small><h2>Your year<br>in training</h2>
    <div class="fx-bars">${bars.map((v, i) => `<i style="background:${cols[i]}" data-h="${Math.max(14, Math.round(v / max * 150))}"></i>`).join('')}</div>
    <div class="fx-big" id="fxYearN">${st.sessions}</div><small>workouts and runs logged</small>
    <div class="fx-grid"><div><b>${st.runKm} km</b><small>run</small></div><div><b>${st.bestStreak} days</b><small>best habit streak</small></div><div><b>${st.bestMonth}</b><small>strongest month</small></div></div>
    <p class="fx-hint">Tap to close</p>`;
  document.body.appendChild(s);
  s.onclick = () => { s.classList.remove('on'); setTimeout(() => s.remove(), 350); };
  requestAnimationFrame(() => requestAnimationFrame(() => {
    s.classList.add('on');
    s.querySelectorAll('.fx-bars i').forEach((b, i) => {
      if (on()) b.animate([{ height: '0px' }, { height: b.dataset.h + 'px' }], { duration: 900, delay: 250 + i * 110, easing: 'cubic-bezier(.2,.9,.3,1.2)', fill: 'forwards' });
      else b.style.height = b.dataset.h + 'px';
    });
    countUp(s.querySelector('#fxYearN'), st.sessions, '', 1400);
  }));
}
