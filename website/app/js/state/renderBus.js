/**
 * renderBus.js
 * ------------------------------------------------------------------
 * Every screen re-renders by calling one global render() function
 * (router.js), and navigation actions (push/pop/switchTab) need to
 * trigger it too. But router.js also needs to import every screen
 * to dispatch to them - so if navigation.js imported render()
 * directly from router.js, we'd have a circular import (router →
 * screens → navigation → router).
 *
 * This tiny module breaks that cycle: it holds a swappable render
 * function reference. main.js wires the real render() into it once,
 * at boot, after everything else has loaded. Everyone else just
 * calls requestRender() and doesn't need to know where render()
 * actually lives.
 * ------------------------------------------------------------------
 */

let currentRender = () => {};

/** Called once by main.js at boot, with the real render() from router.js. */
export function setRenderFn(fn) {
  currentRender = fn;
}

/** Call this instead of importing render() directly, to avoid circular imports. */
export function requestRender() {
  currentRender();
}
