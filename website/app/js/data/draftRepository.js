/**
 * draftRepository.js
 * ------------------------------------------------------------------
 * The in-progress workout draft - persisted continuously while
 * you're mid-session so leaving the app (accidental back, OS
 * killing it) doesn't lose logged sets. Cleared once you Finish or
 * explicitly Discard. Only one draft can exist at a time.
 * ------------------------------------------------------------------
 */

import { persist, getData } from './storage.js';

export function saveDraft(trackState) {
  const data = getData();
  data.draft = trackState;
  persist();
}

export function getDraft() {
  return getData().draft;
}

export function clearDraft() {
  const data = getData();
  data.draft = null;
  persist();
}
