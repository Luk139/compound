/**
 * iosNav.js
 * ------------------------------------------------------------------
 * iPhone-only navigation feel for the web (PWA) version: screens slide
 * in from the right when you open something and slide back when you go
 * back, tabs cross-fade, and you can swipe from the left edge to go back
 * like in a native iOS app (a home-screen web app gets no system back
 * gesture on its own).
 *
 * Only active when <html> has the "ios" class (set by webShim.js), so
 * the Android app behaves exactly as before.
 * ------------------------------------------------------------------
 */

import { nav, canGoBack, goBack, BOTTOM_TABS } from '../state/navigation.js';

const isIOS = () => document.documentElement.classList.contains('ios');
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'; // close to UIKit's navigation curve

let last = { tab: nav.tab, depth: nav.stack.length };
let skipNextAnimation = false;

function animate(kind) {
  const app = document.getElementById('app');
  if (!app || !app.animate) return;
  if (kind === 'push') {
    app.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], { duration: 380, easing: EASE });
  } else if (kind === 'pop') {
    app.animate([{ transform: 'translateX(-28%)', opacity: 0.6 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 340, easing: EASE });
  } else if (kind === 'tab') {
    app.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }
}

/** Wraps the router's render() so every screen change gets the matching iOS transition. */
export function withIosNav(render) {
  return () => {
    render();
    if (!isIOS()) return;
    const now = { tab: nav.tab, depth: nav.stack.length };
    let kind = null;
    if (now.tab !== last.tab) {
      // opening a section from Home slides in like a pushed screen, going back slides it out
      if (nav.dir === 'back') kind = 'pop';
      else if (BOTTOM_TABS.includes(last.tab) && !BOTTOM_TABS.includes(now.tab)) kind = 'push';
      else kind = 'tab';
    }
    else if (now.depth > last.depth) kind = 'push';
    else if (now.depth < last.depth) kind = 'pop';
    last = now;
    nav.dir = null;
    if (kind && !skipNextAnimation) {
      if (kind !== 'tab') document.getElementById('app').scrollTop = 0;
      animate(kind);
    }
    skipNextAnimation = false;
  };
}

/** Edge swipe from the left to go back one screen. */
function installSwipeBack() {
  const EDGE = 28;        // px from the left edge where a swipe may start
  const COMMIT = 0.33;    // share of the screen width that counts as "go back"
  let startX = 0, startY = 0, dx = 0, tracking = false, decided = false;
  const app = () => document.getElementById('app');

  document.addEventListener('touchstart', (e) => {
    if (!isIOS() || !canGoBack()) return;
    const modal = document.getElementById('modalRoot');
    if (modal && !modal.hidden) return;
    const t = e.touches[0];
    if (t.clientX > EDGE) return;
    tracking = true; decided = false; dx = 0;
    startX = t.clientX; startY = t.clientY;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const t = e.touches[0];
    const mx = t.clientX - startX, my = t.clientY - startY;
    if (!decided) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      decided = true;
      if (Math.abs(my) > Math.abs(mx)) { tracking = false; return; } // vertical scroll, not a back swipe
    }
    dx = Math.max(0, mx);
    const el = app();
    el.style.transition = 'none';
    el.style.transform = `translateX(${dx}px)`;
    el.style.boxShadow = '-12px 0 24px rgba(0,0,0,0.5)';
  }, { passive: true });

  const end = () => {
    if (!tracking) return;
    tracking = false;
    const el = app();
    const width = window.innerWidth;
    if (dx > width * COMMIT) {
      el.style.transition = `transform 220ms ${EASE}`;
      el.style.transform = `translateX(${width}px)`;
      setTimeout(() => {
        el.style.transition = 'none'; el.style.transform = ''; el.style.boxShadow = '';
        skipNextAnimation = true;
        goBack();
        el.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 160 });
      }, 200);
    } else {
      el.style.transition = `transform 260ms ${EASE}`;
      el.style.transform = 'translateX(0)';
      setTimeout(() => { el.style.transition = ''; el.style.boxShadow = ''; el.style.transform = ''; }, 270);
    }
  };
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
}

installSwipeBack();

/** Large titles: the small bar title appears once the big one has scrolled away. */
document.addEventListener('scroll', (e) => {
  const app = document.getElementById('app');
  const title = document.getElementById('topbarTitle');
  if (e.target !== app || !title || !title.dataset.large) return;
  const want = app.scrollTop > 38 ? title.dataset.large : '';
  if (title.textContent !== want) title.textContent = want;
}, true);
