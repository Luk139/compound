/**
 * foodNoteRepository.js
 * ------------------------------------------------------------------
 * A FoodNote is a plain-text daily food log, Google-Keep style - the
 * text is the primary content; calories/protein/carbs/fat are all
 * optional and null unless the user (or later, the planned Gemini
 * macro-guess feature) fills them in. Multiple notes can exist per
 * date, same as sessions/runs.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData } from './storage.js';
import { normalizeFoodNotes } from './syncMerge.js';

export function listFoodNotes() {
  return Object.values(getData().foodNotes).sort((a, b) => b.date.localeCompare(a.date));
}

export function getFoodNote(id) {
  return getData().foodNotes[id];
}

export function foodNotesByDate(dateStr) {
  return Object.values(getData().foodNotes).filter(n => n.date === dateStr);
}

export function saveFoodNote(note) {
  const data = getData();
  const id = note.id || uid();
  data.foodNotes[id] = { id, date: note.date, text: note.text, calories: note.calories ?? null, protein: note.protein ?? null, carbs: note.carbs ?? null, fat: note.fat ?? null };
  // AI mode: per-line estimates (so only new lines get estimated), and whether the totals were typed by hand
  if (note.aiLines && Object.keys(note.aiLines).length) data.foodNotes[id].aiLines = note.aiLines;
  if (note.macrosManual) data.foodNotes[id].macrosManual = true;
  // one note per day: if that day already had a note (e.g. the date was changed, or the website
  // added one meanwhile), the two are combined
  normalizeFoodNotes(data);
  persist();
  return data.foodNotes[id] || foodNotesByDate(note.date)[0];
}

export function deleteFoodNote(id) {
  const data = getData();
  delete data.foodNotes[id];
  persist();
}
