/**
 * journalRepository.js
 * ------------------------------------------------------------------
 * A JournalEntry is a plain-text daily journal log, deliberately as
 * simple as a FoodNote - one entry per date, the text is everything.
 *
 * The one extra piece: writing a phrase in single square brackets
 * inside an entry - [Some Topic] - creates (or links to, if it
 * already exists) a JournalNote titled exactly that phrase. This is
 * a small, deliberately much-simpler cousin of Obsidian's [[wikilink]]
 * backlinking, not a full note-taking system - a JournalNote has no
 * required content of its own; it exists to be a named point other
 * entries can reference, and its own "content" from the app's point
 * of view is mostly the list of entries that mention it (computed on
 * the fly via getBacklinksForNote, never stored redundantly) plus,
 * optionally, freeform text someone adds to it directly later.
 *
 * Matching happens on the exact bracketed string, case-sensitive -
 * [Reading] and [reading] are two different notes. Simpler to reason
 * about and predict than case-folding, at the cost of occasionally
 * creating a near-duplicate note if someone's capitalization drifts -
 * an acceptable tradeoff for how small this feature is meant to stay.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData } from './storage.js';

const BRACKET_PATTERN = /\[([^\[\]]+)\]/g;

/** Every unique bracketed phrase found in a piece of entry text, in the order first seen. */
export function extractLinkedTitles(text) {
  const titles = [];
  const seen = new Set();
  let match;
  BRACKET_PATTERN.lastIndex = 0;
  while ((match = BRACKET_PATTERN.exec(text))) {
    const title = match[1].trim();
    if (title && !seen.has(title)) { seen.add(title); titles.push(title); }
  }
  return titles;
}

export function listJournalEntries() {
  return Object.values(getData().journalEntries).sort((a, b) => b.date.localeCompare(a.date));
}

export function getJournalEntry(id) {
  return getData().journalEntries[id];
}

export function journalEntriesByDate(dateStr) {
  return Object.values(getData().journalEntries).filter(e => e.date === dateStr);
}

/** Saves an entry and ensures every [Bracketed] phrase in its text has a matching JournalNote,
 *  creating any that don't exist yet - run on every save (not on every keystroke), so a note
 *  never needs to be manually created just to be referenced. */
export function saveJournalEntry(entry) {
  const data = getData();
  const id = entry.id || uid();
  data.journalEntries[id] = { id, date: entry.date, text: entry.text };
  extractLinkedTitles(entry.text).forEach(title => {
    const exists = Object.values(data.journalNotes).some(n => n.title === title);
    if (!exists) {
      const noteId = uid();
      data.journalNotes[noteId] = { id: noteId, title, text: '', createdAt: entry.date };
    }
  });
  persist();
  return data.journalEntries[id];
}

/** Deleting moves the entry to Recently Deleted (journalTrash) for TRASH_DAYS, same as the
 *  website, so an accidental delete can be undone. */
export const TRASH_DAYS = 30;
export function deleteJournalEntry(id) {
  const data = getData();
  const e = data.journalEntries[id];
  if (!e) return;
  if (!data.journalTrash) data.journalTrash = {};
  data.journalTrash[id] = { ...e, deletedAt: new Date().toISOString() };
  delete data.journalEntries[id];
  persist();
}
export function listJournalTrash() {
  const data = getData();
  const t = data.journalTrash || {};
  const cutoff = Date.now() - TRASH_DAYS * 86400000;
  let changed = false;
  Object.keys(t).forEach(id => { if (!t[id].deletedAt || Date.parse(t[id].deletedAt) < cutoff) { delete t[id]; changed = true; } });
  if (changed) persist();
  return Object.values(t).sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
}
export function restoreJournalEntry(id) {
  const data = getData();
  const e = (data.journalTrash || {})[id];
  if (!e) return;
  const { deletedAt, ...entry } = e;
  data.journalEntries[id] = entry;
  delete data.journalTrash[id];
  persist();
}
export function deleteJournalEntryForever(id) {
  const data = getData();
  if (data.journalTrash) delete data.journalTrash[id];
  persist();
}
export function emptyJournalTrash() {
  getData().journalTrash = {};
  persist();
}

export function listJournalNotes() {
  return Object.values(getData().journalNotes).sort((a, b) => a.title.localeCompare(b.title));
}

export function getJournalNote(id) {
  return getData().journalNotes[id];
}

export function getJournalNoteByTitle(title) {
  return Object.values(getData().journalNotes).find(n => n.title === title);
}

/** Lets someone add their own freeform text to a note beyond just its title - entirely
 *  optional; a note with no text of its own is still fully usable via its backlinks alone. */
export function updateJournalNoteText(id, text) {
  const data = getData();
  if (data.journalNotes[id]) { data.journalNotes[id].text = text; persist(); }
}

export function deleteJournalNote(id) {
  const data = getData();
  delete data.journalNotes[id];
  persist();
}

/** Every journal entry that mentions this note's exact title in brackets, most recent first -
 *  computed fresh each time rather than stored, so it's never at risk of going stale relative
 *  to the entries themselves. */
export function getBacklinksForNote(title) {
  return listJournalEntries().filter(e => extractLinkedTitles(e.text).includes(title));
}
