import { openGateway, readTurn, GatewayError } from '../model-gateway.js';
import { getCurrentUser } from '../supabase.js';
import { parseLessonReply } from './lesson-chat.js';
import { TIER_MODES } from './teaching-effort.js';

// Study needs one structured turn, not the general Assistant's tool discovery loop.
// Only a completed, validated reply is persisted; partial prose is a replaceable preview.
export function lessonPreview(raw) {
  const source = String(raw || '').trim();
  if (!source.startsWith('{') && !source.startsWith('```')) return source.slice(0, 3500).split('?')[0];
  const match = source.match(/"blocks"\s*:\s*\[\s*\{\s*"type"\s*:\s*"text"\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)/);
  if (!match) return '';
  let value = match[1].replace(/\\(?:u[0-9a-f]{0,3})?$/i, '');
  try { value = JSON.parse('"' + value + '"'); } catch { return ''; }
  const end = value.indexOf('?');
  return (end < 0 ? value : value.slice(0, end + 1)).slice(0, 3500);
}

export async function requestLesson({ history, instruction, image, messageId, signal, tier = 'standard', onPreview = () => {}, onStatus = () => {} }, gateway = { openGateway, readTurn }) {
  // The tier decides which gateway mode, and therefore which model, answers.
  const mode = TIER_MODES[tier] || 'study';
  const account = getCurrentUser()?.id;
  const assertActive = () => {
    signal?.throwIfAborted();
    if (!account || getCurrentUser()?.id !== account) throw new DOMException('Study account changed.', 'AbortError');
  };
  assertActive();
  const messages = [{ role: 'system', content: instruction }, ...history.map(m => ({ role: m.role, content: m.content }))];
  if (image) {
    const current = messages.findLast(m => m.role === 'user');
    current.content = [{ type: 'text', text: current.content }, { type: 'image_url', image_url: { url: `data:${image.type};base64,${image.base64}` } }];
  }
  const deadline = AbortSignal.timeout(90_000);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  for (let attempt = 0; attempt < 2; attempt++) {
    assertActive();
    let raw = '';
    try {
      const res = await gateway.openGateway({ mode, messages, turnId: messageId, idempotencyKey: messageId }, active);
      const result = await gateway.readTurn(res, { signal: active, onThinking: () => {}, onProvider: () => {}, onText: text => {
        assertActive(); raw += text;
        onStatus('Writing a reply…'); onPreview(lessonPreview(raw));
      } });
      assertActive(); active.throwIfAborted();
      if (!result.text?.trim()) throw new GatewayError('No reply received.', 502);
      return parseLessonReply(result.text);
    } catch (error) {
      assertActive();
      if (deadline.aborted) throw new Error('The tutor took too long to respond. Your message is saved. Try the reply again.');
      // A JSON preview is never a committed answer, so a dropped partial stream can
      // safely restart once using the SAME turn key. Do not retry auth/quota/schema errors.
      if (attempt || /credit|quota|allowance/i.test(error.code||'') || !([502, 503, 504].includes(error.status) || error instanceof TypeError)) throw error;
      onPreview(''); onStatus('Reconnecting…');
    }
  }
}
