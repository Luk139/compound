/**
 * exportSections.js
 * ------------------------------------------------------------------
 * Export only parts of your data (e.g. just workouts and runs to ask
 * an AI about training) instead of always the whole backup with
 * journal, food and every habit in it.
 *
 * buildExport(data, sectionIds, { hidePrivate }) makes the file:
 * only the chosen sections, plus a small `compoundExport` header that
 * says what's inside. Private habits (and their logs) are left out
 * while "Hide private habits" is on.
 *
 * applyImport(current, file) restores a file: an old full backup
 * (no header) replaces everything as before; a partial export only
 * replaces the sections it contains and keeps everything else, and
 * keeps private habits that were left out of the file.
 *
 * No imports, so the exact same file runs on the phone (www/js/data)
 * and the website (website/js). GENERATED COPY in both places - edit
 * both together.
 * ------------------------------------------------------------------
 */

export const SECTIONS = [
  { id: 'training', label: 'Workouts', hint: 'workouts, exercises, logged sessions, plans, programs', keys: ['exercises', 'workouts', 'plans', 'programs', 'sessions', 'runTemplates', 'pinnedProgramId', 'pinnedPlanId'] },
  { id: 'runs', label: 'Runs', hint: 'logged runs and run plans', keys: ['runs', 'runTemplates'] },
  { id: 'habits', label: 'Habits', hint: 'habits and what you ticked', keys: ['habits', 'habitLogs'] },
  { id: 'food', label: 'Food', hint: 'food notes and macros', keys: ['foodNotes'] },
  { id: 'weight', label: 'Weight', hint: 'weight entries', keys: ['weightEntries'] },
  { id: 'journal', label: 'Journal', hint: 'journal entries, linked notes, recently deleted', keys: ['journalEntries', 'journalNotes', 'journalTrash'] },
];
export const ALL_SECTION_IDS = SECTIONS.map(s => s.id);

const clone = (o) => JSON.parse(JSON.stringify(o));

export function buildExport(data, sectionIds, { hidePrivate = false } = {}) {
  const ids = ALL_SECTION_IDS.filter(id => sectionIds.includes(id));
  const out = {};
  SECTIONS.filter(s => ids.includes(s.id)).forEach(s => s.keys.forEach(k => {
    if (data[k] !== undefined) out[k] = clone(data[k]);
  }));
  let privateLeftOut = false;
  if (hidePrivate && out.habits) {
    const priv = new Set(Object.values(out.habits).filter(h => h && h.private).map(h => h.id));
    if (priv.size) {
      privateLeftOut = true;
      priv.forEach(id => delete out.habits[id]);
      Object.keys(out.habitLogs || {}).forEach(lid => { if (priv.has(out.habitLogs[lid].habitId)) delete out.habitLogs[lid]; });
    }
  }
  return {
    compoundExport: { version: 1, sections: ids, exportedAt: new Date().toISOString(), privateHabitsLeftOut: privateLeftOut },
    ...out,
  };
}

/** Short name for the file, e.g. "workouts-runs" or "backup" for everything. */
export function exportFileTag(sectionIds) {
  const ids = ALL_SECTION_IDS.filter(id => sectionIds.includes(id));
  if (ids.length === ALL_SECTION_IDS.length) return 'backup';
  return ids.map(id => SECTIONS.find(s => s.id === id).label.toLowerCase()).join('-');
}

/** Is this file something applyImport understands? */
export function isImportable(file) {
  if (!file || typeof file !== 'object') return false;
  if (file.compoundExport && Array.isArray(file.compoundExport.sections)) return true;
  return !!(file.exercises && file.workouts && file.plans); // old full backup
}

/** Labels of what a file contains, for the confirm dialog. */
export function importLabels(file) {
  if (!file.compoundExport) return null; // full backup
  return SECTIONS.filter(s => file.compoundExport.sections.includes(s.id)).map(s => s.label);
}

export function applyImport(current, file) {
  if (!file.compoundExport) return clone(file); // old full backup: replaces everything, as always
  const out = clone(current || {});
  const ids = file.compoundExport.sections;
  SECTIONS.filter(s => ids.includes(s.id)).forEach(s => s.keys.forEach(k => {
    if (file[k] !== undefined) out[k] = clone(file[k]);
    else if (k === 'pinnedProgramId' || k === 'pinnedPlanId') out[k] = null;
    else out[k] = {};
  }));
  // private habits that were left out of the file stay as they are
  if (file.compoundExport.privateHabitsLeftOut && ids.includes('habits') && current) {
    Object.values(current.habits || {}).forEach(h => { if (h && h.private && !out.habits[h.id]) out.habits[h.id] = clone(h); });
    const keep = new Set(Object.values(current.habits || {}).filter(h => h && h.private).map(h => h.id));
    Object.entries(current.habitLogs || {}).forEach(([lid, l]) => { if (keep.has(l.habitId)) out.habitLogs[lid] = clone(l); });
  }
  delete out.compoundExport;
  return out;
}
