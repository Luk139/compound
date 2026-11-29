/**
 * sessionRepository.js
 * ------------------------------------------------------------------
 * A Session is one completed, logged workout: which Workout it was,
 * the date, RPE, and the actual sets performed per exercise. This
 * is the historical record - separate from the in-progress draft
 * (see draftRepository.js), which is what's being built up live
 * while you're still tracking a session.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData } from './storage.js';

export function listSessions() {
  return Object.values(getData().sessions).sort((a, b) => b.date.localeCompare(a.date));
}

export function getSession(id) {
  return getData().sessions[id];
}

export function sessionsByDate(dateStr) {
  return Object.values(getData().sessions).filter(s => s.date === dateStr);
}

/**
 * Finds the most recent past session containing this exercise and returns that session's entry
 * for it (its date + logged sets) - used to show a "Last time" reference while logging a new
 * session, so you can see what weight/reps you did before without hunting through history.
 * Returns null if the exercise has never been logged before.
 */
import * as ProgramRepo from './programRepository.js';

/** True if this session counted for a program week whose label or note mentions "deload" - used
 *  to keep deload sessions out of "last time" references, since a deliberately lighter week
 *  doesn't tell you what you can actually lift normally. */
function isDeloadSession(sessionId) {
  const hit = ProgramRepo.weekForLog(sessionId);
  if (!hit) return false;
  return `${hit.week.label || ''} ${hit.week.note || ''}`.toLowerCase().includes('deload');
}

export function lastLoggedEntryForExercise(exerciseId) {
  const sessions = listSessions()
    .filter(s => s.entries && s.entries.some(e => e.exerciseId === exerciseId) && !isDeloadSession(s.id))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!sessions.length) return null;
  const session = sessions[0];
  const entry = session.entries.find(e => e.exerciseId === exerciseId);
  return { date: session.date, sets: entry.sets };
}

export function saveSession(session) {
  const data = getData();
  const isNew = !session.id || !data.sessions[session.id];
  const id = session.id || uid();
  data.sessions[id] = { ...session, id };
  persist();
  if (isNew) ProgramRepo.recordLogged(id); // counts toward the current program week if it belongs there
  return data.sessions[id];
}

export function deleteSession(id) {
  const data = getData();
  delete data.sessions[id];
  persist();
}
