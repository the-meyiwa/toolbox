import { codeStringHtml } from '../lib/code-strings.js';
/* ============================================================
   Messages — private chats between Toolbox users

   Smart messages: links, emails and phone numbers are tappable (open,
   call, copy…), the first link in a message gets a preview card, and
   the composer previews a link while you type. Call the Assistant into
   any chat with "@assistant …" (or + → Ask the Assistant): it answers
   for everyone, and nobody else has to agree.

   How long a chat is kept is each person's choice (the clock in the
   chat header): 1 hour, 24 hours, or Forever on this device, which
   keeps every message and attachment in this browser's offline storage
   (never online: online copies always go within 24 hours).
   ============================================================ */

import { getCurrentUser } from '../lib/supabase.js';
import { openSettings } from '../lib/settings-ui.js';
import { searchToolboxUsers, avatarMarkup } from '../lib/user-directory.js';
import { listConversations, listMessages, listConversationParticipants, startDirectConversation, sendMessage, votePoll, uploadMessageFile, loadMessageFile, listOnlineToolboxFiles, approveParticipantRequest, setMessageTyping, listMessageTyping, MESSAGE_MAX_LENGTH } from '../lib/messaging-service.js';
import { createTypingSession } from '../lib/messaging-presence.js';
import { list as listOfflineFiles, get as getOfflineFile } from '../lib/artifacts.js';
import { NotificationEngine } from '../lib/notifications.js';
import { icon } from '../lib/icons.js';
import { fileAttrs, fileRefOf, openDownloadMenu } from '../lib/file-surface.js';
import { getFileTypeIcon } from '../lib/file-icons.js';
import { openContextMenu } from '../lib/context-menu.js';
import { pushBack } from '../lib/back-stack.js';
import { installSheetDismiss } from '../lib/sheet-dismiss.js';
import { tbConfirm } from '../lib/dialog.js';
import { showToast } from '../utils.js';
import { smartHtml, firstLink, mentionsAssistant } from '../lib/messaging/smart-text.js';
import { previewFor } from '../lib/messaging/link-preview.js';
import { RETENTION, retentionFor, setRetention, expiresAtFor, archiveMessages, archivedMessages, archiveFile, archivedFile, forgetArchive, mergeMessages } from '../lib/messaging/archive.js';
import { askAssistantInChat, assistantChatJobs, ASSISTANT_TAG } from '../lib/messaging/chat-assistant.js';
import { fs } from '../lib/filesystem.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (v) => new Date(v).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayLabel = (v) => {
  const d = new Date(v), today = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, today)) return 'Today';
  if (same(d, new Date(today.getTime() - 86400000))) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
};
const ago = (v) => {
  if (!v) return '';
  const m = Math.round((Date.now() - new Date(v)) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : new Date(v).toLocaleDateString([], { day: 'numeric', month: 'short' });
};
const fileSize = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);
const svg = (p, s = 16) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const I = {
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  infinity: '<path d="M18.2 8.5a4 4 0 1 1 0 7c-2.2 0-3.9-2-6.2-3.5C9.7 10.5 8 8.5 5.8 8.5a4 4 0 1 0 0 7c2.2 0 3.9-2 6.2-3.5 2.3-1.5 4-3.5 6.2-3.5z"/>',
  device: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  whatsapp: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9.5 8.5c0 3 3 6 6 6l1-1.5-2-1-1 .8a4 4 0 0 1-2.3-2.3l.8-1-1-2z"/>',
};

const sparkle = icon('assistant');
const ASSISTANT_CONVERSATION={conversation_id:'toolbox-assistant',other_name:'Assistant',other_username:'assistant',assistant:true};

export default {
  _cleanup: null,

  render(container, { conversationId = null } = {}) {
    this.destroy();
    const user = getCurrentUser();
    if (!user) {
      container.innerHTML = `<div class="msx-gate"><span class="msx-gate-icon">${user ? '@' : icon('message')}</span>
        <h2>${user ? 'Choose your Messages name' : 'Messages needs your Toolbox account'}</h2>
        <p>${user ? 'Add a unique username and a picture so people can find you.' : 'Sign in and finish your profile to message other Toolbox users and share files.'}</p>
        <button class="btn btn-primary" id="msx-setup">${user ? 'Finish setting up' : 'Set up Messages'}</button></div>`;
      container.querySelector('#msx-setup').onclick = () => openSettings('profile');
      return;
    }

    let active = null, conversations = [], live = [], archived = [], stopped = false, typingSession = null;
    let names = new Map([[user.id, user.displayName || user.username || 'You']]);
    let fingerprint = '', convFingerprint = '', retention = '24h', asking = false, composeLink = null, dismissedLink = null;
    const assistantJobs=assistantChatJobs(user.id);
    const archivedFiles = new Set();
    const cards = new Map();   // link → preview card HTML ('' when it has none)
    let stuck = true;          // the reader is at the newest message

    container.innerHTML = `<div class="msx">
      <aside class="msx-side">
        <div class="msx-side-head"><h2>Messages</h2><button type="button" class="msx-icon-btn" id="msx-new" aria-label="New chat" title="New chat">${icon('plus')}</button></div>
        <label class="msx-search">${icon('search')}<input id="msx-search" placeholder="Search Toolbox users" autocomplete="off" aria-label="Search Toolbox users"></label>
        <div class="msx-results" id="msx-results" hidden></div>
        <div class="msx-list" id="msx-list"></div>
      </aside>
      <section class="msx-chat" aria-label="Conversation">
        <header class="msx-head" id="msx-head" hidden>
          <button type="button" class="msx-icon-btn msx-back" id="msx-back" aria-label="Back to chats">${icon('chevron-left')}</button>
          <div class="msx-head-who" id="msx-who"></div>
          <button type="button" class="msx-keep" id="msx-keep" aria-haspopup="menu"></button>
        </header>
        <div class="msx-stream" id="msx-stream" aria-live="polite">${this.emptyHtml()}</div>
        <div class="msx-typing" id="msx-typing" role="status" aria-live="polite" aria-atomic="true" hidden><span class="msx-dots" aria-hidden="true"><i></i><i></i><i></i></span><span id="msx-typing-label"></span></div>
        <form class="msx-compose" id="msx-compose" hidden>
          <div class="msx-compose-extra" id="msx-compose-extra" hidden></div>
          <div class="msx-compose-row">
            <input type="file" id="msx-file" hidden><input type="file" id="msx-media" accept="image/*,video/*,audio/*" hidden>
            <button type="button" class="msx-plus" id="msx-plus" aria-label="Add to the chat" aria-haspopup="menu">${icon('plus')}</button>
            <div class="msx-field"><div class="msx-mirror" id="msx-mirror" aria-hidden="true"></div><textarea id="msx-input" rows="1" maxlength="${MESSAGE_MAX_LENGTH}" placeholder="Message or @assistant" aria-label="Message"></textarea></div>
            <button class="msx-send" type="submit" aria-label="Send">${icon('arrow-up')}</button>
          </div>
        </form>
        <div class="msx-sheet" id="msx-sheet" hidden></div>
      </section>
    </div>`;

    const $ = (s) => container.querySelector(s);
    const root = $('.msx'), stream = $('#msx-stream'), form = $('#msx-compose'), input = $('#msx-input'), sheet = $('#msx-sheet'), extra = $('#msx-compose-extra');
    // Whether the reader is at the newest message; while they are, the chat stays pinned there as
    // cards, pictures or the Assistant's reply change its height.
    // Content growing below never counts as leaving the bottom: only moving up does.
    let lastTop = 0;
    stream.addEventListener('scroll', () => {
      if (stream.scrollHeight - stream.scrollTop - stream.clientHeight < 80) stuck = true;
      else if (stream.scrollTop < lastTop - 2) stuck = false;
      lastTop = stream.scrollTop;
    }, { passive: true });
    const grew = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => { if (stuck) stream.scrollTop = stream.scrollHeight; })
      : { observe() {}, disconnect() {} };
    const person = (p) => p.assistant ? {id:'assistant',name:'Assistant',username:'assistant'} : ({ id: p.other_id || p.id, email: p.other_email || p.email, username: p.other_username || p.username, name: p.other_name || p.name, avatarUrl: p.other_avatar_url || p.avatarUrl, profilePicture: p.other_profile_picture || p.profilePicture });
    const merged = () => mergeMessages(RETENTION[retention].local ? archived : [], live).filter(m => m.kind !== 'game');

    /* ---------------- conversations ---------------- */

    const renderList = () => {
      $('#msx-list').innerHTML = [ASSISTANT_CONVERSATION,...conversations].map((c) => {
        const p = person(c);
        const keep = retentionFor(user.id, c.conversation_id);
        return `<button type="button" class="msx-conv${active?.conversation_id === c.conversation_id ? ' is-active' : ''}" data-conversation="${esc(c.conversation_id)}">
          ${c.assistant?`<span class="msx-ai-avatar" aria-hidden="true">${sparkle}</span>`:avatarMarkup(p, 44)}
          <span class="msx-conv-text"><strong>${esc(p.name || p.username)}</strong><small>${c.assistant?'Private · This device':`@${esc(p.username || 'toolbox-user')}${keep === 'forever' ? ` · ${svg(I.device, 11)} kept` : ''}`}</small></span>
          <time>${esc(ago(c.last_message_at))}</time></button>`;
      }).join('');
    };
    $('#msx-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-conversation]');
      if (b) openConversation(b.dataset.conversation===ASSISTANT_CONVERSATION.conversation_id?ASSISTANT_CONVERSATION:conversations.find(c => c.conversation_id === b.dataset.conversation));
    });

    let conversationRefresh = null;
    const messageRefreshes = new Map();
    const refreshConversations = () => {
      if (stopped || getCurrentUser()?.id !== user.id) return Promise.resolve();
      if (conversationRefresh) return conversationRefresh;
      conversationRefresh = (async () => { try {
        const next = await listConversations();
        if (stopped || getCurrentUser()?.id !== user.id) return;
        const fp = JSON.stringify(next);
        if (fp !== convFingerprint) { conversations = next; convFingerprint = fp; renderList(); }
        if (active) active = conversations.find(c => c.conversation_id === active.conversation_id) || active;
      } catch { if (!stopped) renderList(); }
      finally { conversationRefresh = null; } })();
      return conversationRefresh;
    };

    /* ---------------- messages ---------------- */

    const bubble = (m, prev) => {
      const mine = m.sender_id === user.id;
      const fromAssistant = m.payload?.from === ASSISTANT_TAG;
      const cont = prev && prev.sender_id === m.sender_id && (prev.payload?.from === ASSISTANT_TAG) === fromAssistant && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60000;
      const onlyHere = RETENTION[retention].local && !live.some(x => x.id === m.id);
      let body;
      if (m.kind === 'file') {
        const pl = m.payload || {};
        body = `<a class="msx-file" href="#" data-file="${esc(m.id)}"${pl.packed ? ` data-packed="1" data-name="${esc(pl.name)}" data-type="${esc(pl.type || '')}"` : ''} ${fileAttrs({ key: `msg:${m.id}`, name: pl.name || m.body || 'file', type: pl.type || '', size: pl.size || 0, url: pl.url, load:async()=>await archivedFile(user.id,m.id) || await loadMessageFile(pl), packed: !!pl.packed, from: 'messaging', fromLabel: 'Messages', date: m.created_at })}>
          <span class="msx-file-icon">${getFileTypeIcon(pl.name || m.body || 'file', pl.type || '', 24)}</span><span><strong>${esc(pl.name || m.body || 'file')}</strong><small>${fileSize(pl.size || 0)}${onlyHere ? ' · on this device' : ''}</small></span>${icon('download')}</a>`;
      } else if (m.kind === 'poll') body = pollHtml(m);
      else if (m.kind === 'participant_request') body = requestHtml(m);
      else {
        const link = firstLink(m.body);
        // A card already fetched is drawn straight away, so a refresh never collapses and regrows it.
        const card = link ? cards.get(link) : undefined;
        body = `<div class="msx-text">${smartHtml(m.body)}</div>${!link || card === '' ? '' : card ? `<div class="msx-preview is-loaded">${card}</div>` : `<div class="msx-preview" data-preview="${esc(link)}"></div>`}`;
      }
      const who = fromAssistant ? `<span class="msx-from">${sparkle} Assistant${m.payload?.asked_by ? ` · asked by ${esc(m.payload.asked_by === user.id ? 'you' : names.get(m.payload.asked_by) || 'someone')}` : ''}</span>`
        : !mine && !cont && names.size > 2 ? `<span class="msx-from">${esc(names.get(m.sender_id) || 'Someone')}</span>` : '';
      return `<div class="msx-row${mine && !fromAssistant ? ' is-mine' : ''}${fromAssistant ? ' is-assistant' : ''}${cont ? ' is-cont' : ''}" data-msg="${esc(m.id)}">
        ${fromAssistant && !cont ? `<span class="msx-ai-avatar" aria-hidden="true">${sparkle}</span>` : ''}
        <div class="msx-bubble">${who}${body}<span class="msx-meta">${onlyHere ? `<span title="Kept on this device">${svg(I.device, 11)}</span>` : ''}<time>${clock(m.created_at)}</time></span></div></div>`;
    };

    const pollHtml = (m) => {
      const st = m.payload || {}, opts = st.options || [];
      const total = opts.reduce((n, o) => n + (o.voters || []).length, 0);
      const mine = opts.some(o => (o.voters || []).includes(user.id));
      return `<div class="msx-poll" data-poll="${esc(m.id)}"><span class="msx-kicker">${icon('chart')} Poll</span><strong>${esc(st.question || 'Poll')}</strong>
        <div class="msx-poll-opts">${opts.map((o, i) => { const v = o.voters || []; const voted = v.includes(user.id); const pct = total ? Math.round(v.length / total * 100) : 0;
          return `<button type="button" data-poll-option="${i}" class="${voted ? 'is-picked' : ''}" aria-pressed="${voted}" style="--p:${pct}%"><span class="msx-poll-fill"></span><span class="msx-poll-text">${voted ? icon('check') : ''}${esc(o.text)}</span><small>${total ? `${pct}% · ` : ''}${v.length}</small></button>`; }).join('')}</div>
        <small class="msx-poll-foot">${total} vote${total === 1 ? '' : 's'} · ${mine ? 'tap your choice to take it back' : 'tap an option to vote'}</small></div>`;
    };
    const requestHtml = (m) => {
      const r = m.payload || {}, approvals = r.approvals || [], agreed = approvals.includes(user.id);
      return `<div class="msx-request" data-request="${esc(m.id)}"><div><strong>Add ${esc(r.target_name || 'someone')}?</strong><small>Everyone in this chat must agree.</small></div><button type="button" ${agreed ? 'disabled' : ''}>${agreed ? 'Agreed' : 'Agree'} · ${approvals.length}/${r.required_count || '?'}</button></div>`;
    };

    const render = ({ initial = false } = {}) => {
      if (!active) return;
      const list = merged();
      const near = stuck;
      const prevTop = stream.scrollTop;
      let html = '', lastDay = '', prev = null;
      for (const m of list) {
        const day = dayLabel(m.created_at);
        if (day !== lastDay) { html += `<div class="msx-day"><span>${esc(day)}</span></div>`; lastDay = day; prev = null; }
        html += bubble(m, prev);
        prev = m;
      }
      if (asking) html += `<div class="msx-row is-assistant is-pending"><span class="msx-ai-avatar" aria-hidden="true">${sparkle}</span><div class="msx-bubble"><span class="msx-from">${sparkle} Assistant</span><span class="msx-dots"><i></i><i></i><i></i></span></div></div>`;
      stream.innerHTML = html ? `<div class="msx-log">${html}</div>` : this.emptyHtml(true, RETENTION[retention],!!active?.assistant);
      // At the bottom: stay there. Reading further up: stay on the same messages (new ones arrive below).
      if (initial || near) { stuck = true; stream.scrollTop = stream.scrollHeight; } else stream.scrollTop = prevTop;
      grew.disconnect();
      const log = stream.querySelector('.msx-log');
      if (log) grew.observe(log);
      hydratePreviews(stream);
      form.querySelector('.msx-send').disabled=!!active?.assistant && asking;
      form.setAttribute('aria-busy',String(asking));
      if (initial) stream.querySelectorAll('.msx-row').forEach((r, i, all) => { if (i >= all.length - 8) r.animate?.([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: (i - all.length + 8) * 30, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' }); });
    };

    const previewCard = (p) => `<a class="msx-card" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">
      ${p.image ? `<span class="msx-card-img"><img src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></span>` : ''}
      <span class="msx-card-text"><small>${p.icon ? `<img src="${esc(p.icon)}" alt="" width="14" height="14" referrerpolicy="no-referrer" onerror="this.remove()">` : svg(I.link, 12)} ${esc(p.site || '')}</small>${p.title ? `<strong>${esc(p.title)}</strong>` : ''}${p.description ? `<span>${esc(p.description)}</span>` : ''}</span></a>`;
    const hydratePreviews = (scope) => {
      scope.querySelectorAll('.msx-preview[data-preview]:not(.is-loaded)').forEach((slot) => {
        slot.classList.add('is-loaded');
        const href = slot.dataset.preview;
        previewFor(href).then((p) => {
          cards.set(href, p ? previewCard(p) : '');
          if (!slot.isConnected) return;
          // A card growing above what you are reading must not push the messages away.
          const above = !stuck && slot.getBoundingClientRect().top < stream.getBoundingClientRect().top;
          const before = stream.scrollHeight;
          if (!p) slot.remove(); else slot.innerHTML = cards.get(href);
          if (above) stream.scrollTop += stream.scrollHeight - before;
          if (p && !above) slot.animate?.([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
        });
      });
    };

    const refreshMessages = ({ initial = false } = {}) => {
      if (!active || stopped || getCurrentUser()?.id !== user.id) return;
      if(active.assistant)return;
      const id = active.conversation_id;
      const pending = messageRefreshes.get(id);
      if (pending) { pending.initial ||= initial; return pending.job; }
      const request = { initial, job: null };
      messageRefreshes.set(id, request);
      request.job = (async () => { try {
        const next = await listMessages(id);
        if (stopped || getCurrentUser()?.id !== user.id || active?.conversation_id !== id) return;
        const fp = JSON.stringify(next.map(m => [m.id, m.body, m.payload]));
        if (fp === fingerprint && !request.initial) return;
        live = next; fingerprint = fp;
        if (RETENTION[retention].local) await keepOnDevice(id, next);
        if (!stopped && active?.conversation_id === id) render({ initial: request.initial });
      } catch (err) { if (!stopped && active?.conversation_id === id && request.initial) stream.innerHTML = `<div class="msx-error">${esc(err.message)}</div>`; }
      finally { messageRefreshes.delete(id); } })();
      return request.job;
    };

    /** Forever: every message and attachment is copied to this device as it arrives. */
    const keepOnDevice = async (id, messages = live) => {
      try {
        await archiveMessages(user.id, id, messages);
        const saved = await archivedMessages(user.id, id);
        if (stopped || getCurrentUser()?.id !== user.id) return;
        if (active?.conversation_id === id) archived = saved;
        for (const m of messages.filter(x => x.kind === 'file' && !archivedFiles.has(x.id))) {
          archivedFiles.add(m.id);
          if (await archivedFile(user.id, m.id)) continue;
          fetchFileBlob(m).then(blob => blob && archiveFile(user.id, m.id, blob)).catch(() => archivedFiles.delete(m.id));
        }
      } catch { /* no offline storage: the chat still works */ }
    };
    const fetchFileBlob = (m) => (m ? loadMessageFile(m.payload || {}) : null);

    const openConversation = async (c) => {
      if (!c || stopped || getCurrentUser()?.id !== user.id) return;
      const changed = active?.conversation_id !== c.conversation_id;
      if (changed) endTyping();
      window.dispatchEvent(new CustomEvent('toolbox:conversation-open', { detail: { id: c.conversation_id } }));
      active = c;
      if (changed) { live = []; archived = []; fingerprint = ''; asking = assistantJobs.has(c.conversation_id); }
      retention = c.assistant?'forever':retentionFor(user.id, c.conversation_id);
      const p = person(c);
      if (p.id && !c.assistant) names.set(p.id, p.name || p.username || 'Someone');
      $('#msx-who').innerHTML = `${c.assistant?`<span class="msx-ai-avatar" aria-hidden="true">${sparkle}</span>`:avatarMarkup(p, 38)}<span><strong>${esc(p.name || p.username)}</strong><small>${c.assistant?'Private conversation':`@${esc(p.username || 'toolbox-user')}`}</small></span>`;
      paintKeep();
      $('#msx-keep').disabled=!!c.assistant;
      $('#msx-head').hidden = false; form.hidden = false;
      root.classList.add('has-chat');
      renderList();
      if(c.assistant){endTyping();live=await archivedMessages(user.id,c.conversation_id).catch(()=>[]);if(active?.conversation_id!==c.conversation_id||stopped)return;render({initial:true});input.placeholder='Message Assistant';return;}
      input.placeholder='Message or @assistant';
      beginTyping(c.conversation_id);
      listConversationParticipants(c.conversation_id).then((ps) => { for (const x of ps || []) names.set(x.id, x.name || x.username || 'Someone'); }).catch(() => {});
      if (RETENTION[retention].local) archived = await archivedMessages(user.id, c.conversation_id).catch(() => []);
      await NotificationEngine.clearConversation(c.conversation_id);
      if (stopped || active?.conversation_id !== c.conversation_id || getCurrentUser()?.id !== user.id) return;
      await refreshMessages({ initial: true });
      if (matchMedia('(pointer: fine)').matches) input.focus();
    };

    /* ---------------- how long it is kept ---------------- */

    const paintKeep = () => {
      const r = RETENTION[retention];
      const b = $('#msx-keep');
      b.innerHTML = `${svg(r.local ? I.infinity : I.clock, 14)}<span>${esc(r.short)}</span>`;
      b.title = active?.assistant?'Private conversation kept on this device.':r.note;
      b.classList.toggle('is-forever', r.local);
    };
    $('#msx-keep').addEventListener('click', (e) => {
      if (!active) return;
      const r = e.currentTarget.getBoundingClientRect();
      const id = active.conversation_id;
      const items = Object.entries(RETENTION).map(([k, v]) => ({
        label: v.label, hint: v.note, icon: k === retention ? icon('check') : svg(v.local ? I.infinity : I.clock, 15),
        action: async () => {
          retention = k;
          setRetention(user.id, id, k);
          paintKeep(); renderList();
          if (v.local) { await keepOnDevice(id); showToast('This chat is now kept on this device.', 'success'); }
          render();
        },
      }));
      items.push({ label: 'Remove the copy on this device', icon: icon('trash'), destructive: true, action: async () => {
        if (!(await tbConfirm('Messages older than 24 hours will be gone from this device for good.', { title: 'Remove the saved copy', confirmText: 'Remove', destructive: true }))) return;
        const n = await forgetArchive(user.id, id).catch(() => 0);
        archived = [];
        if (retention === 'forever') { retention = '24h'; setRetention(user.id, id, '24h'); paintKeep(); renderList(); }
        render();
        showToast(n ? `Removed ${n} saved message${n === 1 ? '' : 's'} from this device.` : 'Nothing was saved on this device.', 'info');
      } });
      openContextMenu({ x: r.left, y: r.bottom + 6, title: 'Keep this chat', items, label: 'How long this chat is kept' });
    });

    /* ---------------- smart text: links, numbers, emails ---------------- */

    const copy = async (text, what = 'Copied') => {
      try { await navigator.clipboard.writeText(text); showToast(what, 'success', 1800); } catch { showToast('Could not copy here: select and copy it instead.', 'warning'); }
    };
    stream.addEventListener('click', async (e) => {
      const copyCode = e.target.closest('[data-copy-code]');
      if (copyCode) {
        const code = copyCode.closest('.msx-code')?.querySelector('code')?.textContent || '';
        try {
          await navigator.clipboard.writeText(code);
          copyCode.textContent = 'Copied'; copyCode.classList.add('is-done');
          setTimeout(() => { copyCode.textContent = 'Copy'; copyCode.classList.remove('is-done'); }, 1600);
        } catch { showToast('Could not copy here: select and copy it instead.', 'warning'); }
        return;
      }
      const ent = e.target.closest('.msx-entity');
      if (ent) {
        e.preventDefault();
        const r = ent.getBoundingClientRect(), v = ent.dataset.value, href = ent.dataset.href, kind = ent.dataset.entity;
        const items = kind === 'url' ? [
          { label: 'Open link', icon: icon('external'), action: () => window.open(href, '_blank', 'noopener,noreferrer') },
          { label: 'Copy link', icon: icon('copy'), action: () => copy(href, 'Link copied') },
        ] : kind === 'phone' ? [
          { label: `Call ${v}`, icon: svg(I.phone, 15), action: () => { window.location.href = href; } },
          { label: 'Copy number', icon: icon('copy'), action: () => copy(v, 'Number copied') },
          { label: 'Message on WhatsApp', icon: svg(I.whatsapp, 15), action: () => window.open(`https://wa.me/${href.replace(/[^\d]/g, '').replace(/^0/, '234')}`, '_blank', 'noopener') },
          { label: 'Send a text', icon: icon('message'), action: () => { window.location.href = href.replace('tel:', 'sms:'); } },
        ] : [
          { label: 'Write an email', icon: svg(I.mail, 15), action: () => { window.location.href = href; } },
          { label: 'Copy address', icon: icon('copy'), action: () => copy(v, 'Address copied') },
        ];
        openContextMenu({ x: r.left, y: r.bottom + 4, title: v, items, label: `Actions for ${v}` });
        return;
      }
      const opt = e.target.closest('[data-poll-option]');
      if (opt) { vote(opt); return; }
      const agree = e.target.closest('[data-request] button');
      if (agree) {
        agree.disabled = true;
        try { await approveParticipantRequest(agree.closest('[data-request]').dataset.request); await refreshMessages(); await refreshConversations(); } catch (err) { agree.disabled = false; showToast(err.message, 'error'); }
        return;
      }
      const file = e.target.closest('a.msx-file');
      if (file) openFile(e, file);
    });

    // Right-click or long-press a message: copy it, or ask the Assistant about it.
    stream.addEventListener('contextmenu', async (e) => {
      const row = e.target.closest('.msx-row[data-msg]');
      if (!row || e.target.closest('.msx-entity, a')) return;
      const m = merged().find(x => x.id === row.dataset.msg);
      if (!m) return;
      const sel = String(window.getSelection?.() || '').trim();
      const code = e.target.closest('.msx-code')?.querySelector('code')?.textContent;
      e.preventDefault();
      const { calendarTextItems } = await import('../lib/text-actions.js');
      openContextMenu({ x: e.clientX, y: e.clientY, title: 'Message', label: 'Message actions', items: [
        ...calendarTextItems(sel || m.body || ''),
        ...(sel ? [{ label: 'Copy selection', icon: icon('copy'), action: () => copy(sel) }] : []),
        ...(code && !sel ? [{ label: 'Copy code', icon: icon('copy'), action: () => copy(code, 'Code copied') }] : []),
        { label: 'Copy message', icon: icon('copy'), action: () => copy(m.payload?.question || m.payload?.name || m.body) },
        { label: 'Ask the Assistant about this', icon: sparkle, action: () => { input.value = `@assistant about "${String(m.body || '').slice(0, 120)}": `; grow(); input.focus(); } },
      ] });
    });

    const openFile = async (e, link) => {
      e.preventDefault();
      const id = link.dataset.file;
      const ref = fileRefOf(link);
      if (!ref) return;
      ref.load = async onProgress => {
        const onlyHere = !live.some(m => m.id === id);
        const local = onlyHere || RETENTION[retention].local ? await archivedFile(user.id, id) : null;
        return local || await loadMessageFile(merged().find(m => m.id === id)?.payload || {}, onProgress);
      };
      await openDownloadMenu(ref, link);
    };

    const vote = async (button) => {
      const card = button.closest('[data-poll]');
      const m = live.find(x => x.id === card.dataset.poll);
      if (!m || card.dataset.busy) return;
      const i = Number(button.dataset.pollOption), before = m.payload;
      const had = (before.options?.[i]?.voters || []).includes(user.id);
      m.payload = { ...before, options: (before.options || []).map((o, j) => ({ ...o, voters: [...(o.voters || []).filter(x => x !== user.id), ...(j === i && !had ? [user.id] : [])] })) };
      render();
      try { m.payload = await votePoll(m.id, i, before); } catch (err) { m.payload = before; showToast(err.message, 'error'); }
      render();
    };

    /* ---------------- sending, and the Assistant ---------------- */

    const post = async (body, kind = 'text', payload = {}, target = active, blob = null) => {
      stuck = true;   // what you send (or ask the Assistant) is shown at the bottom
      if((stopped&&!target.assistant)||getCurrentUser()?.id!==user.id)throw new Error('Your account changed.');
      const sent = target.assistant ? {id:crypto.randomUUID(),sender_id:user.id,body,kind,payload,created_at:new Date().toISOString()} : await sendMessage(target.conversation_id, body, kind, payload, { expiresAt: expiresAtFor(retentionFor(user.id,target.conversation_id)) });
      if((stopped&&!target.assistant)||getCurrentUser()?.id!==user.id)throw new Error('Your account changed.');
      if(target.assistant){if(blob && !await archiveFile(user.id,sent.id,blob))throw new Error('Attachments kept on this device must be 50 MB or smaller.');await archiveMessages(user.id,target.conversation_id,[sent]);}
      if(getCurrentUser()?.id!==user.id)throw new Error('Your account changed.');
      if(stopped||active?.conversation_id!==target.conversation_id)return sent;
      live.push(sent);
      if (RETENTION[retention].local && !target.assistant) keepOnDevice(active.conversation_id);
      render();
      return sent;
    };

    const callAssistant = async (question,target,chatMessages) => {
      if (!target || assistantJobs.has(target.conversation_id)) return;
      const controller=new AbortController();assistantJobs.set(target.conversation_id,controller);
      let chatTools=[...(chatMessages.findLast(message=>message.payload?.chatTools)?.payload.chatTools || [])];
      const available=()=>!controller.signal.aborted && (!stopped||target.assistant) && getCurrentUser()?.id===user.id;
      const chatScope={conversationId:target.conversation_id,ownerId:user.id,isActive:available,getTools:()=>chatTools,saveTool:tool=>{if(!available())throw new Error('This conversation is no longer available.');chatTools=[...chatTools.filter(item=>item.id!==tool.id),tool];}};
      asking = active?.conversation_id===target.conversation_id; if(!stopped)render();
      const convId = target.conversation_id;
      try {
        const result = await askAssistantInChat({ messages:chatMessages, names, askerId: user.id, question, signal:controller.signal,privateChat:!!target.assistant,returnResult:true,chatScope });
        if(!available())return;
        asking = false;
        await post(result.reply, 'text', { from: ASSISTANT_TAG, asked_by: user.id,...(chatTools.length?{chatTools}:{}) },target);
        if(target.assistant)for(const item of result.toolResults.filter(r=>(r.artifactRef || (r.filename && /^(data:|blob:)/.test(r.dataUrl || ''))) && r.success!==false && r.status!=='error' && r.action!=='files.read' && r.toolName!=='read_file')){try{const {readResource}=await import('../lib/actions/resources.js');const file=item.artifactRef?await readResource(item.artifactRef):{name:item.filename,blob:await(await fetch(item.dataUrl)).blob()};await post(file.name,'file',{from:ASSISTANT_TAG,name:file.name,type:file.blob.type,size:file.blob.size},target,file.blob);}catch{}}
        if(!stopped)refreshConversations();
      } catch (err) {
        asking = false; if(!stopped)render();
        if(err.name==='AbortError')return;
        showToast(/quota|limit/i.test(err.message) ? err.message : `The Assistant could not answer: ${err.message}`, 'error');
      } finally {assistantJobs.delete(convId);asking=!!active&&assistantJobs.has(active.conversation_id);if(!stopped)render();window.dispatchEvent(new CustomEvent('toolbox:messages-assistant-done',{detail:{owner:user.id,conversationId:convId}}));}
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const value = input.value.trim();
      if (!active || !value) return;
      const target=active,chatMessages=merged();
      if(target.assistant&&assistantJobs.has(target.conversation_id))return;
      typingSession?.stop();
      input.value = ''; grow(); clearExtra();
      try {
        const sent=await post(value,'text',{},target);
        if(!target.assistant)await NotificationEngine.clearConversation(target.conversation_id);
        refreshConversations();
        if (target.assistant || mentionsAssistant(value)) callAssistant(value,target,[...chatMessages,sent]);
      } catch (err) { input.value = value; grow(); showToast(err.message, 'error'); }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
      if (e.key === 'Tab' && extra.querySelector('[data-mention]')) { e.preventDefault(); completeMention(); }
    });
    // The text box can't colour part of its text, so a mirror behind it shows the same text with
    // @assistant highlighted (the box's own text is transparent; its caret is not).
    const mirror = $('#msx-mirror');
    const paintMirror = () => {
      mirror.innerHTML = `${codeStringHtml(input.value).replace(/(^|\s)(@(?:assistant|ai))\b/gi, '$1<span class="msx-mention-live">$2</span>')}\n`;
      mirror.scrollTop = input.scrollTop;
      form.classList.toggle('is-asking', mentionsAssistant(input.value));
    };
    input.addEventListener('scroll', () => { mirror.scrollTop = input.scrollTop; }, { passive: true });
    const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(160, input.scrollHeight)}px`; paintMirror(); };

    // While typing: "@a…" offers the Assistant; a link shows its preview before it is sent.
    let typeTimer = 0;
    const clearExtra = () => { extra.hidden = true; extra.innerHTML = ''; composeLink = null; };
    const completeMention = () => {
      input.value = input.value.replace(/(^|\s)@\w*$/, '$1@assistant ');
      grow(); clearExtra(); input.focus();
    };
    input.addEventListener('input', () => {
      grow();
      typingSession?.input(Boolean(input.value.trim()));
      clearTimeout(typeTimer);
      const v = input.value;
      if (/(^|\s)@(a(s(s(i(s(t(a(nt?)?)?)?)?)?)?)?|ai?)?$/i.test(v) && !/@assistant\s*$/i.test(v)) {
        extra.hidden = false;
        extra.innerHTML = `<button type="button" class="msx-suggest" data-mention>${sparkle}<span><strong>@assistant</strong> ask the Assistant in this chat</span><kbd>Tab</kbd></button>`;
        return;
      }
      if (extra.querySelector('[data-mention]')) clearExtra();
      typeTimer = setTimeout(async () => {
        const link = firstLink(v);
        if (!link || link === dismissedLink) { if (!link) clearExtra(); return; }
        if (link === composeLink) return;
        composeLink = link;
        const p = await previewFor(link);
        if (!p || composeLink !== link) return;
        extra.hidden = false;
        extra.innerHTML = `<div class="msx-compose-card">${previewCard(p)}<button type="button" class="msx-icon-btn" data-dismiss aria-label="Remove the preview">${icon('x')}</button></div>`;
      }, 450);
    });
    extra.addEventListener('click', (e) => {
      if (e.target.closest('[data-mention]')) completeMention();
      if (e.target.closest('[data-dismiss]')) { dismissedLink = composeLink; clearExtra(); }
    });

    /* ---------------- the + menu ---------------- */

    const askHere = () => {
      if (!active || form.hidden) { showToast('Open a chat, then type @assistant to ask the Assistant there.', 'info'); return; }
      if (!/(^|\s)@(assistant|ai)\b/i.test(input.value)) input.value = `@assistant ${input.value}`.trimEnd() + ' ';
      grow(); input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    };
    window.addEventListener('toolbox:messages-ask-assistant', askHere);

    $('#msx-plus').addEventListener('click', (e) => {
      if (!active) return;
      const r = e.currentTarget.getBoundingClientRect();
      openContextMenu({ x: r.left, y: r.top - 8, trigger: 'button', title: 'Add to the chat', label: 'Add to the chat', items: [
        ...(assistantJobs.has(active.conversation_id)?[{label:'Stop Assistant',icon:icon('x'),action:()=>assistantJobs.get(active.conversation_id)?.abort()}]:[]),
        { label: 'Ask the Assistant', hint: active.assistant?'Private conversation':'It answers for everyone here', icon: sparkle, action: askHere },
        ...(!active.assistant?[{ label: 'Poll', icon: icon('chart'), action: pollSheet }]:[]),
        { label: 'Photo, video or audio', icon: icon('image'), action: () => $('#msx-media').click() },
        { label: 'File from this device', icon: icon('paperclip'), action: () => $('#msx-file').click() },
        { label: 'Toolbox file', icon: icon('file'), children: [
          { label: 'Online files', action: () => filesSheet('online') },
          { label: 'Offline files', action: () => filesSheet('offline') },
        ] },
        ...(!active.assistant?[{ label: 'Add a person', hint: 'Everyone here must agree', icon: icon('plus'), action: peopleSheet }]:[]),
      ] });
    });

    const sendFile = async (file) => {
      if (!file || !active) return;
      const target=active;
      if(target.assistant){await post(file.name,'file',{name:file.name,type:file.type,size:file.size},target,file);return;}
      const pl = await uploadMessageFile(file, target.conversation_id);
      const sent = await post(file.name, 'file', pl,target);
      if (RETENTION[retention].local) archiveFile(user.id, sent.id, file).catch(() => {});
    };
    for (const id of ['#msx-file', '#msx-media']) $(id).addEventListener('change', async (e) => { try { await sendFile(e.target.files[0]); } catch (err) { showToast(err.message, 'error'); } e.target.value = ''; });

    let sheetLifetime = null, sheetBack = null;
    const closeSheet = (restoreFocus = true) => {
      sheetLifetime?.abort(); sheetLifetime = null;
      sheetBack?.(); sheetBack = null;
      if (sheet.contains(document.activeElement)) document.activeElement.blur();
      sheet.hidden = true; sheet.innerHTML = '';
      if (restoreFocus && !stopped && root.isConnected) $('#msx-plus').focus({ preventScroll: true });
    };
    const openSheet = (html) => {
      closeSheet(false); sheetLifetime = new AbortController();
      sheet.hidden = false;
      sheet.innerHTML = `<div class="msx-sheet-card">${html}</div>`;
      const card = sheet.querySelector('.msx-sheet-card');
      card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', card.querySelector('strong')?.textContent || 'Add to the chat'); card.tabIndex = -1;
      card.animate?.([{ opacity: 0, transform: 'translate3d(0,16px,0)' }, { opacity: 1, transform: 'none' }], { duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 300, easing: 'cubic-bezier(.22,1,.36,1)' });
      card.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => closeSheet(); });
      card.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeSheet(); } }, { signal: sheetLifetime.signal });
      sheetBack = pushBack(() => closeSheet());
      installSheetDismiss(card, { handles: '.msx-sheet-head', dismiss: closeSheet, signal: sheetLifetime.signal });
      card.focus({ preventScroll: true });
      return card;
    };
    sheet.addEventListener('click', (e) => { if (e.target === sheet) { e.preventDefault(); e.stopPropagation(); closeSheet(); } });

    const filesSheet = async (mode) => {
      const card = openSheet(`<div class="msx-sheet-head"><strong>${mode === 'online' ? 'Online' : 'Offline'} Toolbox files</strong><button type="button" class="msx-icon-btn" data-close aria-label="Close">${icon('x')}</button></div><div class="msx-sheet-list">Loading…</div>`);
      const listEl = card.querySelector('.msx-sheet-list');
      try {
        const files = mode === 'online' ? (await fs.list('/Online',{storage:'online'})).filter(f=>!f.isDirectory) : (await fs.listAllMeta()).filter(f=>!f.isDirectory && f.storage!=='online');
        if (stopped || sheet.hidden || !card.isConnected) return;
        listEl.innerHTML = files.length ? files.map(f => `<button type="button" data-pick="${esc(f.id)}"><span class="msx-file-icon">${icon('file')}</span><span><strong>${esc(f.name)}</strong><small>${esc(f.kind || 'Toolbox file')}</small></span></button>`).join('') : `<p class="msx-muted">No ${mode} Toolbox files yet.</p>`;
        listEl.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-pick]');
          if (!b) return;
          const meta = files.find(f => f.id === b.dataset.pick);
          try {
            const blob=await fs.readFile(meta.path,{storage:mode,encoding:'blob'});
            await sendFile(new File([blob],meta.name,{type:meta.mimeType || blob.type}));
            closeSheet();
          } catch (err) { showToast(err.message, 'error'); }
        });
      } catch (err) { if (card.isConnected && !sheet.hidden) listEl.innerHTML = `<p class="msx-error">${esc(err.message)}</p>`; }
    };

    const pollSheet = () => {
      const card = openSheet(`<div class="msx-sheet-head"><strong>New poll</strong><button type="button" class="msx-icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
        <form class="msx-poll-form"><label><span>Question</span><input name="question" maxlength="200" required placeholder="Ask the group…" autocomplete="off"></label>
        <div class="msx-poll-inputs">${[1, 2].map(n => `<input name="option" maxlength="80" placeholder="Option ${n}" autocomplete="off">`).join('')}</div>
        <button type="button" class="msx-link-btn" data-add>${icon('plus')} Add option</button>
        <p class="msx-error" role="alert" hidden></p>
        <div class="msx-sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-primary">Send poll</button></div></form>`);
      const f = card.querySelector('form'), opts = card.querySelector('.msx-poll-inputs'), err = card.querySelector('.msx-error'), add = card.querySelector('[data-add]');
      card.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => closeSheet(); });
      f.question.focus();
      add.onclick = () => { const n = opts.children.length; if (n >= 6) return; opts.insertAdjacentHTML('beforeend', `<input name="option" maxlength="80" placeholder="Option ${n + 1}" autocomplete="off">`); opts.lastElementChild.focus(); add.hidden = opts.children.length >= 6; };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const q = f.question.value.trim(), options = [...opts.querySelectorAll('input')].map(i => i.value.trim()).filter(Boolean);
        const fail = (t) => { err.textContent = t; err.hidden = false; };
        if (!q) return fail('Write the question first.');
        if (options.length < 2) return fail('Add at least two options.');
        if (new Set(options.map(o => o.toLowerCase())).size !== options.length) return fail('Each option needs to be different.');
        try { await post(q, 'poll', { question: q, options: options.map(text => ({ text, voters: [] })) }); closeSheet(); refreshConversations(); }
        catch (e2) { fail(/kind_check|violates check/i.test(e2.message) ? 'Polls need the latest Messages database update (supabase/messaging.sql).' : e2.message); }
      };
    };

    const peopleSheet = async () => {
      const card = openSheet(`<div class="msx-sheet-head"><div><strong>Add a person</strong><small>Everyone in this chat must agree</small></div><button type="button" class="msx-icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
        <label class="msx-search">${icon('search')}<input type="search" placeholder="Search people" autocomplete="off" aria-label="Search Toolbox users"></label><div class="msx-sheet-list"><p class="msx-muted">Start typing to find someone.</p></div>`);
      const search = card.querySelector('input'), listEl = card.querySelector('.msx-sheet-list');
      const peopleLifetime = sheetLifetime;
      let members = [];
      try { members = await listConversationParticipants(active.conversation_id); } catch { members = [{ id: user.id }, person(active)]; }
      if (stopped || peopleLifetime.signal.aborted || !card.isConnected) return;
      const have = new Set(members.map(m => m.id));
      let t = 0;
      peopleLifetime.signal.addEventListener('abort', () => clearTimeout(t), { once: true });
      search.oninput = () => {
        clearTimeout(t);
        const q = search.value.trim();
        if (q.length < 2) { listEl.innerHTML = '<p class="msx-muted">Type at least two characters.</p>'; return; }
        t = setTimeout(async () => {
          try {
            const people = (await searchToolboxUsers(q)).filter(p => !have.has(p.id));
            if (stopped || !card.isConnected || sheet.hidden || search.value.trim() !== q) return;
            listEl.innerHTML = people.length ? people.map(p => `<button type="button" data-person="${esc(p.id)}">${avatarMarkup(p, 36)}<span><strong>${esc(p.name)}</strong><small>@${esc(p.username || 'toolbox-user')}</small></span></button>`).join('') : '<p class="msx-muted">No one else found.</p>';
            listEl.onclick = async (e) => {
              const b = e.target.closest('[data-person]');
              if (!b) return;
              const p = people.find(x => x.id === b.dataset.person);
              b.disabled = true;
              try { await post(`Add ${p.name}`, 'participant_request', { target_id: p.id, target_name: p.name, approvals: [user.id], required_count: Math.max(2, members.length) }); closeSheet(); }
              catch (err) { b.disabled = false; showToast(err.message, 'error'); }
            };
          } catch (err) { if (card.isConnected && !sheet.hidden) listEl.innerHTML = `<p class="msx-error">${esc(err.message)}</p>`; }
        }, 220);
      };
      requestAnimationFrame(() => { if (card.isConnected && !sheet.hidden) search.focus({ preventScroll: true }); });
    };

    /* ---------------- search, typing, back ---------------- */

    let searchTimer = 0;
    const results = $('#msx-results');
    $('#msx-search').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      const q = e.target.value.trim();
      if (!q) { results.hidden = true; return; }
      searchTimer = setTimeout(async () => {
        results.hidden = false;
        results.innerHTML = '<div class="msx-list-empty">Searching…</div>';
        try {
          const people = await searchToolboxUsers(q);
          results.innerHTML = people.length ? people.map(p => `<button type="button" class="msx-conv" data-user="${esc(p.id)}">${avatarMarkup(p, 40)}<span class="msx-conv-text"><strong>${esc(p.name)}</strong><small>@${esc(p.username || 'toolbox-user')}</small></span></button>`).join('') : '<div class="msx-list-empty">No Toolbox users found.</div>';
          results.onclick = async (ev) => {
            const b = ev.target.closest('[data-user]');
            if (!b) return;
            const p = people.find(x => x.id === b.dataset.user);
            const id = await startDirectConversation(p.id);
            await refreshConversations();
            results.hidden = true; $('#msx-search').value = '';
            openConversation(conversations.find(x => x.conversation_id === id) || { conversation_id: id, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [`other_${k}`, v])) });
          };
        } catch (err) { results.innerHTML = `<div class="msx-error">${esc(err.message)}</div>`; }
      }, 260);
    });
    $('#msx-new').onclick = () => user.username?$('#msx-search').focus():openSettings('profile');
    $('#msx-back').onclick = () => { endTyping(); root.classList.remove('has-chat'); };

    const renderTyping = (ids) => {
      $('#msx-typing').hidden = !ids.length;
      $('#msx-typing-label').textContent = ids.length ? `${ids.slice(0, 2).map(id => names.get(id) || 'Someone').join(' and ')}${ids.length > 2 ? ' and others' : ''} ${ids.length === 1 ? 'is' : 'are'} typing…` : '';
    };
    const endTyping = () => { typingSession?.close(); typingSession = null; renderTyping([]); };
    const beginTyping = (id) => {
      endTyping();
      typingSession = createTypingSession({
        ownId: user.id,
        isVisible: () => !document.hidden && !stopped && root.classList.contains('has-chat') && active?.conversation_id === id && getCurrentUser()?.id === user.id,
        publish: (typing) => (getCurrentUser()?.id === user.id ? setMessageTyping(id, typing) : Promise.resolve()),
        read: () => listMessageTyping(id),
        onChange: (ids) => { if (!stopped && active?.conversation_id === id) renderTyping(ids); },
      });
    };
    const stopTyping = () => typingSession?.stop();
    const visibilityChanged = () => { if (document.hidden) { stopTyping(); renderTyping([]); } else { void refreshConversations(); void refreshMessages(); } };
    input.addEventListener('blur', stopTyping);
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('pagehide', stopTyping);

    renderList();
    refreshConversations().then(() => {
      if (conversationId) openConversation(conversationId===ASSISTANT_CONVERSATION.conversation_id?ASSISTANT_CONVERSATION:conversations.find(c => c.conversation_id === conversationId));
    });
    const poll = setInterval(() => { if (!document.hidden) { void refreshConversations(); void refreshMessages(); } }, 5000);
    const assistantDone=async event=>{if(event.detail?.owner!==user.id||active?.conversation_id!==event.detail.conversationId||!active.assistant||stopped)return;const id=active.conversation_id;const rows=await archivedMessages(user.id,id);if(stopped||active?.conversation_id!==id)return;live=rows;asking=assistantJobs.has(id);render();};
    window.addEventListener('toolbox:messages-assistant-done',assistantDone);
    this._cleanup = () => { stopped = true; closeSheet(false); for(const [id,job] of assistantJobs)if(id!==ASSISTANT_CONVERSATION.conversation_id)job.abort();grew.disconnect(); window.removeEventListener('toolbox:messages-ask-assistant', askHere);window.removeEventListener('toolbox:messages-assistant-done',assistantDone);document.removeEventListener('visibilitychange',visibilityChanged);window.removeEventListener('pagehide',stopTyping); clearInterval(poll); clearTimeout(searchTimer); clearTimeout(typeTimer); endTyping(); };
  },

  emptyHtml(inChat = false, keep = null, assistant = false) {
    if(assistant)return `<div class="msx-empty"><span>${sparkle}</span><h3>Assistant</h3><p>Ask a question, work with your files, or hand me a task. This conversation stays on this device.</p></div>`;
    return inChat
      ? `<div class="msx-empty"><span>${icon('message')}</span><h3>Say hello</h3><p>${esc(keep?.note || '')} Type @assistant to bring the Assistant in.</p></div>`
      : `<div class="msx-empty"><span>${icon('message')}</span><h3>Your chats</h3><p>Pick a chat, or search for anyone on Toolbox. Links, numbers and emails become tappable, and the Assistant can join any chat.</p></div>`;
  },

  destroy() { this._cleanup?.(); this._cleanup = null; },
};
