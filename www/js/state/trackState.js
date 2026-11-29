/**
 * trackState.js
 * ------------------------------------------------------------------
 * The in-progress workout session - built up live while you're on
 * the Track screen, auto-saved to the draft repository on every
 * change, and cleared on Finish or Discard.
 *
 * Unlike `nav` (state/navigation.js), this needs to be reassigned
 * wholesale (a fresh session object, or null) rather than having
 * its properties mutated in place. A plain `export let trackState`
 * wouldn't work for that: ES module imports are read-only live
 * views of the exported binding, so another file doing
 * `trackState = null` on an imported value would fail. Wrapping it
 * in a box object (`{ current: ... }`) sidesteps that - every
 * module mutates the box's `.current` property instead of the
 * binding itself, which is a normal object mutation and works fine
 * across files, same as `nav` above.
 * ------------------------------------------------------------------
 */

/** @type {{ current: import('../models/types.js').TrackState | null }} */
export const trackStateBox = { current: null };
