/* ============================================================
   TOOLBOX — The mini Assistant, everywhere

   Ctrl/Cmd+K and every "Ask Assistant" open the small floating box over
   whatever is open (js/lib/mini-assistant.js), not the full chat. It
   knows the page: the tool and what is on screen in it, a selected bit
   of text, or a file. The full Assistant pop-up opens only when the
   person continues in chat (or resumes a chat with Ctrl/Cmd+Shift+K).

     openMini({ prompt, send, artifact, context })   open (or bring back) the box
     toggleMini()                                    Ctrl/Cmd+K
     isMiniOpen()

   The talk is kept while the page stays open, and cleared when the
   person leaves it, like the viewer's.
   ============================================================ */

let mini = null;
let opening = null;
const sessions = new Map();   // page (location.hash) → { turns, history }
const pageKey = () => (location.hash || '#home').split('?')[0];

export const isMiniOpen = () => !!mini?.open;

/** What the box knows about: the open tool, a file, or nothing in particular. */
async function contextFor({ context, artifact }) {
  const file = artifact?.file;
  if (file) {
    const base = { name: artifact.name || file.name || 'file', kind: file.type || 'file' };
    try {
      if (/^image\//.test(file.type)) return { ...base, kind: 'picture', image: await downscaled(file) };
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')) {
        const { openPdfJs } = await import('./pdf/pdfjs-loader.js');
        const { extractText, pagesToText } = await import('./pdf/text.js');
        const { doc } = await openPdfJs(new Uint8Array(await file.arrayBuffer()));
        try { return { ...base, kind: 'PDF', text: pagesToText(await extractText(doc, { pages: Array.from({ length: Math.min(doc.numPages, 40) }, (_, i) => i) })) }; } finally { doc.destroy?.(); }
      }
      if (/^text\/|json|xml|csv|markdown|javascript/.test(file.type) || /\.(txt|md|csv|json|js|ts|py|html|css|xml|log)$/i.test(file.name || '')) return { ...base, text: await file.text() };
    } catch { /* fall through: the name alone */ }
    return base;
  }
  const ctx = context === undefined ? await import('./assistant-context.js').then((m) => m.collectContext()).catch(() => null) : context;
  if (ctx && (ctx.summary || ctx.text)) return { tool: true, name: ctx.label || 'this tool', kind: 'tool', text: [ctx.summary, ctx.text].filter(Boolean).join('\n') };
  return { general: true, name: 'Toolbox', kind: 'page' };
}

async function downscaled(file, max = 1280) {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * k); c.height = Math.round(bitmap.height * k);
  c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close?.();
  return c.toDataURL('image/jpeg', 0.85);
}

export async function openMini({ prompt = '', send = true, artifact = null, context, placeholder } = {}) {
  if (opening) await opening;
  if (mini?.open) {
    mini.expand();
    if (prompt) { if (send) mini.ask(prompt); else mini.prefill(prompt); }
    return mini;
  }
  opening = (async () => {
    const { openMiniAssistant } = await import('./mini-assistant.js');
    const key = pageKey();
    if (!sessions.has(key)) sessions.set(key, { turns: [], history: [] });
    const label = context?.label || (artifact?.file ? artifact.name || artifact.file.name : '');
    let job = null;   // the context, read once per box
    mini = openMiniAssistant({
      host: document.body,
      placeholder: placeholder || (label ? `Ask about ${label}…` : 'Ask anything…'),
      context: () => (job ||= contextFor({ context, artifact })),
      session: sessions.get(key),
      // Only now does the full Assistant open: the question (and the file) go with it.
      onContinue: async ({ question }) => {
        const { openAssistant } = await import('./assistant-popup.js');
        openAssistant({ full: true, forcePopup: true, prompt: question, send: !!question, artifact: artifact?.file ? { ...artifact, prompt: question } : null, context: context ?? null });
      },
    });
    mini.el.classList.add('is-global');
    document.body.classList.add('has-mini-ast');
    // The phone's Back (and the browser's) closes the box before it leaves the page.
    const { pushBack } = await import('./back-stack.js');
    const box = mini;
    const offBack = pushBack(() => box.close());
    mini.onClose = () => { offBack(); document.body.classList.remove('has-mini-ast'); if (mini === box) mini = null; };
    if (prompt) { if (send) mini.ask(prompt); else mini.prefill(prompt); }
    return mini;
  })();
  try { return await opening; } finally { opening = null; }
}

export async function toggleMini(options = {}) {
  if (mini?.open && !mini.collapsed) { mini.close(); return null; }
  return openMini(options);
}

// Leaving the page ends its talk (like closing a file in the viewer).
if (typeof window !== 'undefined') {
  let last = pageKey();
  window.addEventListener('hashchange', () => {
    const now = pageKey();
    if (now === last) return;
    sessions.delete(last);
    last = now;
    mini?.close();
  });
}
