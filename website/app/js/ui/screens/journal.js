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

  const notesLink = `<button class="btn ghost small block" id="viewNotesBtn" style="margin-bottom:16px;">${icon('layers')} Linked notes${noteCount ? ` (${noteCount})` : ''}</button>`;

  if (!entries.length) {
    $app.innerHTML = notesLink + emptyState('No journal entries yet', 'Write about your day.');
    wireJournalRootHandlers();
    return;
  }
  $app.innerHTML = notesLink + entries.map(e => `
    <div class="card card-tap" data-open="${e.id}" style="margin-bottom:8px;">
      <div class="card-row" style="align-items:flex-start;">
        <div class="card-sub">${formatDateLong(e.date)}</div>
        ${delBtn('Delete', `data-del="${e.id}"`)}
      </div>
      <div style="margin-top:4px;white-space:pre-wrap;">${renderTextWithLinks(e.text)}</div>
    </div>`).join('');
  $app.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => openJournalEntryModal(JournalRepo.getJournalEntry(el.dataset.open))));
  $app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async (ev) => {
    ev.stopPropagation(); // don't also open the entry
    const entry = JournalRepo.getJournalEntry(b.dataset.del);
    if (!entry) return;
    const ok = await confirmModal('Delete entry', `Delete the entry from ${formatDateLong(entry.date)}?`, 'Delete');
    if (ok) { JournalRepo.deleteJournalEntry(entry.id); requestRender(); toast('Entry deleted'); }
  }));
  wireJournalLinks($app);
  wireJournalRootHandlers();
}

function wireJournalRootHandlers() {
  document.getElementById('viewNotesBtn').onclick = () => push({ type: 'journalNotesList' });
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
      const ok = await confirmModal('Delete entry', 'Delete this journal entry?', 'Delete');
      if (ok) { JournalRepo.deleteJournalEntry(entry.id); closeModal(); requestRender(); toast('Entry deleted'); }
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
    ${backlinks.length ? backlinks.map(e => `
      <div class="card card-tap" data-open="${e.id}" style="margin-bottom:8px;">
        <div class="card-sub">${formatDateLong(e.date)}</div>
        <div style="margin-top:4px;white-space:pre-wrap;">${renderTextWithLinks(e.text)}</div>
      </div>`).join('') : emptyState('No entries yet', 'Nothing currently mentions this note.')}
  `;
  document.getElementById('delNoteBtn').onclick = async () => {
    const ok = await confirmModal('Delete note', `Delete "${note.title}"? Entries that mention it keep their text. If you save one of those entries again, the note is created again.`, 'Delete');
    if (ok) { JournalRepo.deleteJournalNote(note.id); pop(); toast('Note deleted'); }
  };
  document.getElementById('saveNoteBtn').onclick = () => {
    JournalRepo.updateJournalNoteText(note.id, document.getElementById('noteText').value);
    toast('Note saved');
  };
  $app.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => {
    pop(); // leave the note detail view before opening an entry for editing, so back navigation stays sensible
    openJournalEntryModal(JournalRepo.getJournalEntry(el.dataset.open));
  }));
  wireJournalLinks($app);
}
