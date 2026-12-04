/**
 * screens/journal.js
 * ------------------------------------------------------------------
 * A daily journal, deliberately as simple as the Food screen - one
 * entry per date, the text is everything. The one addition: writing
 * [Some Phrase] inside an entry creates a small linked JournalNote,
 * rendered as a clickable link wherever the entry is displayed, so
 * related entries can be found later via what they mention rather
 * than only by date. See journalRepository.js for the full model.
 *
 * Reached via the Home screen's grid (not a bottom tab), matching Food.
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, delBtn, toast, openModal, closeModal, confirmModal, setTopbar, formatDateLong, emptyState } from '../helpers.js';
import { push, pop } from '../../state/navigation.js';
import { requestRender } from '../../state/renderBus.js';
import * as JournalRepo from '../../data/journalRepository.js';
import { todayStr } from '../../data/storage.js';

/** Escapes the text first (so nothing in it can inject markup), then turns [Bracketed] phrases
 *  into clickable links to their JournalNote - safe because the bracket characters themselves
 *  are never touched by HTML-escaping, so the pattern still matches after esc() runs. */
function renderTextWithLinks(text) {
  return esc(text).replace(/\[([^[\]]+)\]/g, (m, title) =>
    `<span class="journal-link" data-journal-link="${esc(title)}" style="color:var(--habit);text-decoration:underline;cursor:pointer;">[${esc(title)}]</span>`);
}

/** One entry in a list: date + the first few lines only, so every card has the same height and
 *  scrolling back to an older day stays quick. Tapping it opens the full entry. */
function entryCard(e) {
  return `
    <div class="card card-tap jr-card" data-open="${e.id}">
      <div class="card-sub">${formatDateLong(e.date)}</div>
      <div class="jr-preview">${renderTextWithLinks(e.text)}</div>
    </div>`;
}
function wireEntryCards(root) {
  root.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => push({ type: 'journalEntryDetail', id: el.dataset.open })));
}
const monthLabel = (ds) => new Date(ds + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

function wireJournalLinks(root) {
  root.querySelectorAll('[data-journal-link]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation(); // don't also trigger the entry card's own open-for-editing click
      const note = JournalRepo.getJournalNoteByTitle(el.dataset.journalLink);
      if (note) push({ type: 'journalNoteDetail', id: note.id });
    });
  });
}

export function renderJournalRoot() {
  setTopbar({ title: 'Journal', action: () => {
    const existing = JournalRepo.journalEntriesByDate(todayStr())[0];
    openJournalEntryModal(existing || null);
  } });
  const entries = JournalRepo.listJournalEntries();
  const noteCount = JournalRepo.listJournalNotes().length;

  const trashCount = JournalRepo.listJournalTrash().length;
  const notesLink = `<button class="btn ghost small block" id="viewNotesBtn" style="margin-bottom:8px;">${icon('layers')} Linked notes${noteCount ? ` (${noteCount})` : ''}</button>
    <button class="btn ghost small block" id="viewTrashBtn" style="margin-bottom:16px;">${icon('trash')} Recently Deleted${trashCount ? ` (${trashCount})` : ''}</button>`;

  if (!entries.length) {
    $app.innerHTML = notesLink + emptyState('No journal entries yet', 'Write about your day.');
    wireJournalRootHandlers();
    return;
  }
  // grouped by month, so finding e.g. "6 September" means scrolling past a few headers, not walls of text
  let lastMonth = '';
  $app.innerHTML = notesLink + entries.map(e => {
    const m = monthLabel(e.date);
    const head = m !== lastMonth ? `<div class="section-label jr-month">${esc(m)}</div>` : '';
    lastMonth = m;
    return head + entryCard(e);
  }).join('');
  wireEntryCards($app);
  wireJournalLinks($app);
  wireJournalRootHandlers();
}

function wireJournalRootHandlers() {
  document.getElementById('viewNotesBtn').onclick = () => push({ type: 'journalNotesList' });
  document.getElementById('viewTrashBtn').onclick = () => push({ type: 'journalTrash' });
}

/** Moves an entry to Recently Deleted, with an Undo right away. */
function trashEntry(id) {
  JournalRepo.deleteJournalEntry(id);
  requestRender();
  toast('Moved to Recently Deleted', { label: 'Undo', onClick: () => { JournalRepo.restoreJournalEntry(id); requestRender(); } });
}

export function renderJournalTrash() {
  setTopbar({ title: 'Recently Deleted', back: pop });
  const items = JournalRepo.listJournalTrash();
  const intro = `<p class="card-sub" style="margin:0 2px 14px;">Deleted entries stay here for ${JournalRepo.TRASH_DAYS} days, then they're gone for good.</p>`;
  if (!items.length) { $app.innerHTML = intro + emptyState('Nothing here', 'Deleted journal entries show up here.'); return; }
  const left = e => Math.max(0, JournalRepo.TRASH_DAYS - Math.floor((Date.now() - Date.parse(e.deletedAt)) / 86400000));
  $app.innerHTML = intro + items.map(e => `
    <div class="card" style="margin-bottom:8px;">
      <div class="card-sub">${formatDateLong(e.date)} · ${left(e)} days left</div>
      <div style="margin-top:4px;white-space:pre-wrap;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;">${esc(e.text)}</div>
      <div style="display:flex;gap:8px;margin-top:10px;">
        <button class="btn primary small" data-restore="${e.id}">Restore</button>
        ${delBtn('Delete now', `data-forever="${e.id}"`)}
      </div>
    </div>`).join('') + `<button class="btn ghost small block" id="emptyTrashBtn" style="margin-top:8px;color:var(--danger);">Empty Recently Deleted</button>`;
  $app.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => { JournalRepo.restoreJournalEntry(b.dataset.restore); requestRender(); toast('Entry restored'); });
  $app.querySelectorAll('[data-forever]').forEach(b => b.onclick = async () => {
    const ok = await confirmModal('Delete for good', "This entry can't be brought back after this.", 'Delete');
    if (ok) { JournalRepo.deleteJournalEntryForever(b.dataset.forever); requestRender(); }
  });
  document.getElementById('emptyTrashBtn').onclick = async () => {
    const ok = await confirmModal('Empty Recently Deleted', `Delete all ${items.length} entr${items.length === 1 ? 'y' : 'ies'} for good?`, 'Delete');
    if (ok) { JournalRepo.emptyJournalTrash(); requestRender(); }
  };
}

/** The full entry, read-only, with [links] working. Edit from here. */
export function renderJournalEntryDetail(id) {
  const e = JournalRepo.getJournalEntry(id);
  if (!e) { pop(); return; }
  setTopbar({ title: formatDateLong(e.date), back: pop });
  $app.innerHTML = `
    <div class="card jr-full">${renderTextWithLinks(e.text)}</div>
    <div class="btn-row" style="margin-top:12px;">
      <button class="btn secondary small" id="jrEditBtn">${icon('edit')} Edit</button>
    </div>`;
  document.getElementById('jrEditBtn').onclick = () => openJournalEntryModal(JournalRepo.getJournalEntry(id));
  wireJournalLinks($app);
}

export function openJournalEntryModal(entry) {
  const isEdit = !!entry;
  const root = openModal(`
    <h2>${isEdit ? 'Edit Entry' : 'New Journal Entry'}</h2>
    <div class="field"><label>Date</label><input type="date" id="jeDate" value="${isEdit ? entry.date : todayStr()}" /></div>
    <div class="field"><label>What's on your mind?</label><textarea id="jeText" rows="10" placeholder="Write about your day...">${isEdit ? esc(entry.text) : ''}</textarea></div>
    <div class="modal-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveBtn">${isEdit ? 'Save' : 'Add Entry'}</button>
    </div>
    ${isEdit ? `${delBtn('Delete', 'id="delBtn" style="margin-top:14px;"', { block: true })}` : ''}
  `);
  root.querySelector('#cancelBtn').onclick = closeModal;
  root.querySelector('#saveBtn').onclick = () => {
    const text = root.querySelector('#jeText').value.trim();
    if (!text) { toast('Write something first'); return; }
    const date = root.querySelector('#jeDate').value || todayStr();
    JournalRepo.saveJournalEntry({ id: isEdit ? entry.id : undefined, date, text });
    closeModal(); requestRender();
    toast(isEdit ? 'Entry updated' : 'Entry added');
  };
  if (isEdit) {
    root.querySelector('#delBtn').onclick = async () => {
      closeModal(); trashEntry(entry.id);
    };
  }
}

export function renderJournalNotesList() {
  setTopbar({ title: 'Linked Notes', back: pop });
  const notes = JournalRepo.listJournalNotes();
  if (!notes.length) {
    $app.innerHTML = emptyState('No linked notes yet', 'Put a phrase in [brackets] inside a journal entry to create one.');
    return;
  }
  $app.innerHTML = notes.map(n => {
    const backlinkCount = JournalRepo.getBacklinksForNote(n.title).length;
    return `
    <div class="card card-tap" data-open="${n.id}" style="margin-bottom:8px;">
      <div class="card-title" style="font-size:15px;">${esc(n.title)}</div>
      <div class="card-sub">${backlinkCount} entr${backlinkCount === 1 ? 'y' : 'ies'} mention${backlinkCount === 1 ? 's' : ''} this</div>
    </div>`;
  }).join('');
  $app.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => push({ type: 'journalNoteDetail', id: el.dataset.open })));
}

export function renderJournalNoteDetail(id) {
  const note = JournalRepo.getJournalNote(id);
  if (!note) { pop(); return; }
  setTopbar({ title: note.title, back: pop });
  const backlinks = JournalRepo.getBacklinksForNote(note.title);
  $app.innerHTML = `
    <div class="field"><textarea id="noteText" rows="6" placeholder="Add your own notes about ${esc(note.title)} here (optional)...">${esc(note.text)}</textarea></div>
    <div class="btn-row" style="margin-bottom:20px;">
      <button class="btn secondary small" id="saveNoteBtn">Save</button>
      ${delBtn('Delete', 'id="delNoteBtn" style="margin-left:auto;"')}
    </div>
    <div class="section-label">Mentioned in</div>
    ${backlinks.length ? backlinks.map(entryCard).join('') : emptyState('No entries yet', 'Nothing currently mentions this note.')}
  `;
  document.getElementById('delNoteBtn').onclick = async () => {
    const ok = await confirmModal('Delete note', `Delete "${note.title}"? Entries that mention it keep their text. If you save one of those entries again, the note is created again.`, 'Delete');
    if (ok) { JournalRepo.deleteJournalNote(note.id); pop(); toast('Note deleted'); }
  };
  document.getElementById('saveNoteBtn').onclick = () => {
    JournalRepo.updateJournalNoteText(note.id, document.getElementById('noteText').value);
    toast('Note saved');
  };
  wireEntryCards($app);
  wireJournalLinks($app);
}
