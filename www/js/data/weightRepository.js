/**
 * weightRepository.js
 * ------------------------------------------------------------------
 * A WeightEntry is a date + a bodyweight value in kg. One entry per
 * date - logging again on the same date overwrites that date's
 * value rather than creating a second entry, since bodyweight is
 * naturally a "what did I weigh today" measurement, not a log of
 * multiple weigh-ins per day.
 * ------------------------------------------------------------------
 */

import { uid, persist, getData } from './storage.js';

export function listWeightEntries() {
  return Object.values(getData().weightEntries).sort((a, b) => a.date.localeCompare(b.date));
}

export function getWeightOnDate(dateStr) {
  return Object.values(getData().weightEntries).find(w => w.date === dateStr) || null;
}

export function latestWeightEntry() {
  const all = listWeightEntries();
  return all.length ? all[all.length - 1] : null;
}

/** Logs (or overwrites) the weight for a given date. */
export function logWeight(dateStr, weightKg) {
  const data = getData();
  const existing = Object.entries(data.weightEntries).find(([, w]) => w.date === dateStr);
  if (existing) {
    data.weightEntries[existing[0]].weightKg = weightKg;
  } else {
    const id = uid();
    data.weightEntries[id] = { id, date: dateStr, weightKg };
  }
  persist();
}

export function deleteWeightEntry(id) {
  const data = getData();
  delete data.weightEntries[id];
  persist();
}
