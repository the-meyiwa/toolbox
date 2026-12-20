import { booksLibrary as api, readPendingChapter, keepPendingChapter, clearPendingChapter, readingPosition } from '../lib/books-library.js';
import { getCurrentUser } from '../lib/supabase.js';
import { getUserAvatarHtml } from '../lib/profile-pictures.js';
import { isOwner } from '../lib/admin-access.js';
import { renderMarkdown } from '../lib/assistant/markdown.js';
import { icon } from '../lib/icons.js';
import { showToast } from '../utils.js';
import { tbPrompt } from '../lib/dialog.js';
import { pushBack } from '../lib/back-stack.js';
import { installSheetDismiss } from '../lib/sheet-dismiss.js';

const author = person => `<span class="bl-author">${getUserAvatarHtml(person, 28)}<span>${esc(person?.name || 'Author')}${person?.username ? `<small>@${esc(person.username)}</small>` : ''}</span></span>`;
const back = label => `<button class="btn btn-ghost" data-bl="back">${icon('chevron-left')} ${esc(label)}</button>`;
const empty = text => `<p class="bl-empty">${esc(text)}</p>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export default {
  render(container) {
    this.destroy();
    const lifetime = new AbortController(), signal = lifetime.signal, ownerId = getCurrentUser()?.id || null;
    let alive = true, revision = 0, section = 'browse', rows = [], book = null, chapter = null, editing = false;
    let queryTimer = 0, saveTimer = 0, readTimer = 0, pendingSave = null, dirty = false, conflict = false, pageBack = null, swipeOff = null;
    let request = null;
    container.innerHTML = `<div class="bl"><header class="bl-head"><div><h2>Books Library</h2><p>Stories and ideas, a chapter at a time.</p></div><button class="btn btn-primary" data-bl="new">${icon('plus')} New book</button></header>
      <nav class="bl-tabs" role="tablist" aria-label="Books Library"><button role="tab" data-bl="browse" aria-selected="true">Discover</button><button role="tab" data-bl="mine" aria-selected="false">My books</button>${isOwner() ? '<button role="tab" data-bl="moderation" aria-selected="false">Reports</button>' : ''}</nav>
      <label class="bl-search">${icon('search')}<input type="search" aria-label="Search books and authors" placeholder="Search books, authors or chapters" maxlength="200"></label>
      <p class="bl-status" role="status" aria-live="polite"></p><main class="bl-page"></main></div>`;
    const root = container.querySelector('.bl'), page = root.querySelector('.bl-page'), status = root.querySelector('[role=status]'), search = root.querySelector('input[type=search]');
    const options = () => ({ ownerId, signal });
    const valid = () => alive && root.isConnected && (getCurrentUser()?.id || null) === ownerId;
    const note = text => { if (valid()) status.textContent = text; };
    const startRead = () => { request?.abort(); request = new AbortController(); return { signal: AbortSignal.any([signal, request.signal]), ownerId }; };
    const stopPage = () => { revision++; request?.abort(); pageBack?.(); pageBack = null; swipeOff?.(); swipeOff = null; clearTimeout(readTimer); };
    const remember = () => {
      if (!book || !chapter || editing) return;
      readingPosition(book.id, chapter.id, page.scrollTop / Math.max(1, page.scrollHeight - page.clientHeight));
    };
    const buffer = () => { if (editing && chapter && dirty) keepPendingChapter(ownerId, chapter); };
    const readEditor = () => { if (!editing || !chapter) return; chapter.title = page.querySelector('[name=chapter-title]')?.value.trim() || `Chapter ${chapter.position || 1}`; chapter.body = page.querySelector('[name=chapter-body]')?.value ?? chapter.body; };
    const save = async () => {
      clearTimeout(saveTimer); readEditor();
      if (!editing || !chapter || !dirty || conflict || !ownerId) return pendingSave;
      buffer();
      if (pendingSave) { await pendingSave; return dirty && valid() ? save() : null; }
      const activeChapter = chapter, draft = { ...chapter };
      note('Saving draft…');
      pendingSave = api.saveChapter(draft, { ownerId }).then(result => {
        const saved = { ...draft, ...result };
        // Compare against the exact editor snapshot, not whichever chapter is open now.
        clearPendingChapter(ownerId, draft);
        if (!valid() || chapter !== activeChapter) return saved;
        chapter.id = result.id; chapter.revision = result.revision; chapter.position = result.position;
        dirty = chapter.title !== draft.title || chapter.body !== draft.body;
        if (!dirty) { clearPendingChapter(ownerId, draft); clearPendingChapter(ownerId, saved); }
        else buffer();
        note(dirty ? 'More changes waiting to save…' : 'Draft saved · readers see only your published version');
        page.querySelector('[data-bl=publish]')?.removeAttribute('disabled');
        return saved;
      }).catch(error => { if (chapter === activeChapter) { if (error.code === '40001') conflict = true; note(error.message); } throw error; }).finally(() => { pendingSave = null; });
      return pendingSave;
    };
    const leaveEditor = async () => { if (editing) { readEditor(); try { await save(); } catch { /* device buffer keeps the draft */ } } editing = false; clearTimeout(saveTimer); };
    const requireAccount = () => { if (ownerId) return true; showToast('Sign in from Account to write, save or report books.'); return false; };
    const paintRows = append => {
      const scroll = page.scrollTop;
      const html = rows.map(item => `<article class="bl-book" data-book="${esc(item.id)}"><button class="bl-book-open" data-bl="book"><span class="bl-cover" aria-hidden="true">${icon('book-open', { size: 36 })}</span><span><strong>${esc(item.title)}</strong><small>${esc(item.genre || 'Book')} · ${item.chapters} chapter${item.chapters === 1 ? '' : 's'}${item.hidden ? ' · Hidden by moderation' : ''}${!item.published_at ? ' · Draft' : ''}</small><p>${esc(item.summary)}</p>${author(item.author)}</span></button></article>`).join('');
      page.innerHTML = html || empty(section === 'mine' ? 'Your books will appear here. Start one when you are ready.' : 'No books found. Published chapters will appear here.');
      if (rows.length && rows.length % 24 === 0 && append !== false) page.insertAdjacentHTML('beforeend', '<button class="btn btn-secondary bl-more" data-bl="more">Show more</button>');
      page.scrollTop = scroll;
    };
    const list = async (more = false) => {
      await leaveEditor(); remember(); stopPage(); book = chapter = null;
      const load = revision, readOptions = startRead(); note('Loading books…');
      root.querySelector('.bl-search').hidden = section === 'moderation';
      root.querySelectorAll('[role=tab]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.bl === section)));
      try {
        if (section === 'moderation') {
          const reports = await api.reports(readOptions); if (!valid() || load !== revision) return;
          page.innerHTML = reports.length ? reports.map(report => `<article class="bl-report"><h3>${esc(report.title)}</h3><p>${esc(report.reason)}</p><div><button class="btn btn-secondary" data-bl="review" data-book="${esc(report.book_id)}">Review book</button><button class="btn btn-ghost" data-bl="${report.hidden_at ? 'restore' : 'hide'}" data-book="${esc(report.book_id)}">${report.hidden_at ? 'Restore book' : 'Hide book'}</button></div></article>`).join('') : empty('No open reports.');
        } else {
          const found = await api.list({ query: search.value, mine: section === 'mine', offset: more ? rows.length : 0 }, readOptions);
          if (!valid() || load !== revision) return;
          rows = more ? [...rows, ...found] : found; paintRows(found.length === 24);
        }
        note('');
      } catch (error) { if (error.name !== 'AbortError') note(error.message); }
    };
    const openBook = async id => {
      await leaveEditor(); remember(); stopPage(); const load = revision; note('Opening book…');
      try {
        const value = await api.book(id, startRead()); if (!valid() || load !== revision) return;
        book = value; chapter = null; root.querySelector('.bl-search').hidden = true;
        page.innerHTML = `<div class="bl-book-head">${back('Library')}<h2>${esc(book.title)}</h2>${author(book.author)}<p>${esc(book.summary)}</p>${book.hidden ? `<p class="bl-warning">Hidden by moderation. ${esc(book.hidden_reason || '')}</p>` : ''}</div>
          <div class="bl-book-actions">${book.mine ? `<button class="btn btn-primary" data-bl="new-chapter">${icon('plus')} New chapter</button><button class="btn btn-secondary" data-bl="edit-book">Edit book details</button>` : `<button class="btn btn-ghost" data-bl="report">Report book</button>`}${isOwner() ? `<button class="btn btn-ghost" data-bl="${book.hidden ? 'restore' : 'hide'}" data-book="${esc(book.id)}">${book.hidden ? 'Restore book' : 'Hide book'}</button>` : ''}</div>
          <h3 class="bl-section-title">Chapters</h3><ol class="bl-chapters">${book.chapters.map(item => `<li data-chapter="${esc(item.id)}"><button data-bl="${book.mine && !item.published ? 'edit-chapter' : 'read'}"><span>${item.position}</span><strong>${esc(item.title || 'Unpublished chapter')}</strong><small>${item.hidden ? 'Hidden' : item.published ? 'Published' : 'Draft'}</small></button>${book.mine && item.published ? '<button class="btn btn-ghost" data-bl="edit-chapter">Edit</button>' : ''}</li>`).join('')}</ol>${book.chapters.length ? '' : empty('Write your first chapter. Publish when it is ready for readers.')}`;
        const pending = readPendingChapter(ownerId, book?.id);
        if (book.mine && pending?.book_id === book.id) page.insertAdjacentHTML('afterbegin', '<div class="bl-warning">There is an unsynced draft on this device. <button class="btn btn-secondary" data-bl="recover">Recover draft</button></div>');
        page.scrollTop = 0; pageBack = pushBack(() => void list()); note('');
      } catch (error) { if (error.name !== 'AbortError') note(error.message); }
    };
    const editor = async value => {
      await leaveEditor(); stopPage(); chapter = { ...value }; editing = true; dirty = !value.id; conflict = false;
      page.innerHTML = `<header class="bl-editor-head">${back('Chapters')}<div><button class="btn btn-secondary" data-bl="save">Save draft</button><button class="btn btn-primary" data-bl="publish">Publish chapter</button></div></header>
        <label class="bl-field"><span>Chapter title</span><input name="chapter-title" maxlength="160" value="${esc(chapter.title)}" autocomplete="off"></label>
        <div class="bl-write-tabs"><button class="btn btn-ghost" data-bl="write" aria-pressed="true">Write</button><button class="btn btn-ghost" data-bl="preview" aria-pressed="false">Preview</button>${chapter.published ? '<button class="btn btn-ghost" data-bl="unpublish">Unpublish</button>' : ''}</div>
        <textarea class="bl-writing" name="chapter-body" aria-label="Chapter text" maxlength="300000" spellcheck="true">${esc(chapter.body)}</textarea><article class="bl-prose" data-preview hidden></article>`;
      page.scrollTop = 0; note('Drafts are private. Publish shares this chapter with readers.');
      pageBack = pushBack(() => void openBook(book.id));
      swipeOff = installSheetDismiss(page, { handles: '.bl-editor-head', dismiss: () => openBook(book.id), signal });
      if (dirty) { buffer(); saveTimer = setTimeout(() => void save().catch(() => {}), 900); }
    };
    const openChapter = async (id, edit = false) => {
      await leaveEditor(); remember(); stopPage(); const load = revision; note('Opening chapter…');
      try {
        const value = await api.chapter(id, edit, startRead()); if (!valid() || load !== revision) return;
        if (edit) { await editor(value); return; }
        chapter = value;
        const readable = book.chapters.filter(item => item.published && !item.hidden), index = readable.findIndex(item => item.id === id), previous = readable[index - 1], next = readable[index + 1];
        page.innerHTML = `<header class="bl-reader-head">${back('Chapters')}<span>${esc(book.title)}</span></header><article class="bl-prose"><h1>${esc(chapter.title)}</h1>${author(book.author)}${renderMarkdown(chapter.body || '').html}</article>
          <nav class="bl-reader-nav" aria-label="Chapter navigation">${previous ? `<button class="btn btn-secondary" data-bl="jump" data-chapter="${esc(previous.id)}">${icon('chevron-left')} Previous</button>` : '<span></span>'}${next ? `<button class="btn btn-primary" data-bl="jump" data-chapter="${esc(next.id)}">Next ${icon('chevron-right')}</button>` : '<span>End of available chapters</span>'}</nav>`;
        const progress = readingPosition(book.id); page.scrollTop = progress?.chapter === id ? progress.fraction * Math.max(0, page.scrollHeight - page.clientHeight) : 0;
        note(''); pageBack = pushBack(() => void openBook(book.id));
        swipeOff = installSheetDismiss(page, { handles: '.bl-reader-head', dismiss: () => openBook(book.id), signal });
      } catch (error) { if (error.name !== 'AbortError') note(error.message); }
    };
    const bookForm = async existing => {
      if (!requireAccount()) return;
      await leaveEditor(); stopPage();
      book = existing; chapter = null; root.querySelector('.bl-search').hidden = true;
      page.innerHTML = `<form class="bl-book-form">${back(existing ? 'Chapters' : 'Library')}<h2>${existing ? 'Book details' : 'Create a book'}</h2><label class="bl-field"><span>Title</span><input name="title" required maxlength="160" value="${esc(existing?.title || '')}"></label><label class="bl-field"><span>Genre</span><input name="genre" maxlength="80" value="${esc(existing?.genre || '')}"></label><label class="bl-field"><span>About this book</span><textarea name="summary" maxlength="3000" rows="5">${esc(existing?.summary || '')}</textarea></label><p>Your account name and current avatar appear as the author. New books stay private until you publish a chapter.</p><button class="btn btn-primary" type="submit">${existing ? 'Save details' : 'Create book'}</button></form>`;
      page.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault(); const data = new FormData(event.target), button = event.target.querySelector('[type=submit]'); button.disabled = true;
        try { const result = await api.saveBook({ ...existing, title: data.get('title'), summary: data.get('summary'), genre: data.get('genre') }, options()); if (valid()) await openBook(result.id); }
        catch (error) { note(error.message); } finally { button.disabled = false; }
      }, { signal });
      pageBack = pushBack(() => existing ? void openBook(existing.id) : void list()); note('');
    };
    root.addEventListener('input', event => {
      if (event.target === search) { clearTimeout(queryTimer); queryTimer = setTimeout(() => void list(), 220); return; }
      if (editing && event.target.matches('[name=chapter-title],[name=chapter-body]')) {
        readEditor(); dirty = true; try { buffer(); } catch (error) { note(error.message); }
        clearTimeout(saveTimer); if (!conflict) saveTimer = setTimeout(() => void save().catch(() => {}), 900);
      }
    }, { signal });
    root.addEventListener('click', async event => {
      const button = event.target.closest('[data-bl]'); if (!button || button.disabled) return;
      const action = button.dataset.bl;
      try {
        if (['browse', 'mine', 'moderation'].includes(action)) { if (action !== 'browse' && !requireAccount()) return; section = action; await list(); }
        else if (action === 'more') await list(true);
        else if (action === 'new') await bookForm(null);
        else if (action === 'book' || action === 'review') await openBook(button.closest('[data-book]').dataset.book);
        else if (action === 'back') { if (chapter || page.querySelector('.bl-book-form') && book) await openBook(book.id); else await list(); }
        else if (action === 'edit-book') await bookForm(book);
        else if (action === 'new-chapter') await editor({ book_id: book.id, title: `Chapter ${book.chapters.length + 1}`, body: '', position: book.chapters.length + 1 });
        else if (action === 'read' || action === 'jump' || action === 'edit-chapter') await openChapter(button.closest('[data-chapter]').dataset.chapter, action === 'edit-chapter');
        else if (action === 'recover') { const pending = readPendingChapter(ownerId, book?.id); if (pending) { await editor(pending); dirty = true; note('Recovered device draft. Save before publishing.'); } }
        else if (action === 'save') await save();
        else if (action === 'preview' || action === 'write') { readEditor(); const preview = page.querySelector('[data-preview]'); if (action === 'preview') preview.innerHTML = renderMarkdown(chapter.body).html; preview.hidden = action !== 'preview'; page.querySelector('.bl-writing').hidden = action === 'preview'; page.querySelector('[data-bl=preview]').setAttribute('aria-pressed', String(action === 'preview')); page.querySelector('[data-bl=write]').setAttribute('aria-pressed', String(action === 'write')); }
        else if (action === 'publish' || action === 'unpublish') {
          button.disabled = true; await save(); if (dirty || conflict || !chapter.id) throw new Error('Save the draft successfully before publishing.');
          await api.publish(chapter, action === 'publish', options()); chapter.published = action === 'publish'; note(action === 'publish' ? 'Chapter published. Readers can find it now.' : 'Chapter unpublished. Your draft is kept.');
          const unpublish = page.querySelector('[data-bl=unpublish]');
          if (!chapter.published) unpublish?.remove();
          else if (!unpublish) page.querySelector('.bl-write-tabs').insertAdjacentHTML('beforeend', '<button class="btn btn-ghost" data-bl="unpublish">Unpublish</button>');
        } else if (action === 'report' && requireAccount()) { const reason = await tbPrompt('What should the owner review?', '', { title: 'Report book', multiline: true }); if (reason?.trim()) { await api.report(book.id, reason.trim().slice(0,1000), options()); note('Report sent to the owner.'); } }
        else if ((action === 'hide' || action === 'restore') && isOwner()) { const id = button.dataset.book; const reason = action === 'hide' ? await tbPrompt('Reason for hiding this book', '', { title: 'Moderate book' }) : ''; if (reason != null) { await api.moderate(id, action === 'hide', reason, options()); if (book?.id === id) await openBook(id); else await list(); } }
      } catch (error) { if (error.name !== 'AbortError') note(error.message); }
      finally { if (button.isConnected) button.disabled = false; }
    }, { signal });
    page.addEventListener('scroll', () => { clearTimeout(readTimer); readTimer = setTimeout(remember, 250); }, { signal, passive: true });
    const onHide = () => { remember(); if (editing && dirty) { readEditor(); try { buffer(); } catch (error) { note(error.message); } } };
    window.addEventListener('pagehide', onHide, { signal });
    this.cleanup = () => { onHide(); alive = false; clearTimeout(queryTimer); clearTimeout(saveTimer); clearTimeout(readTimer); stopPage(); lifetime.abort(); rows = []; book = chapter = null; root.remove(); };
    void list();
  },
  destroy() { this.cleanup?.(); this.cleanup = null; },
};
