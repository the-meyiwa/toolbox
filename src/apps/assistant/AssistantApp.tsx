import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import type { InstalledAppRecord } from '@runtime/manifest';
import type { ToolboxSDK } from '@sdk/types';
import { evaluateExpression } from '../calculator/evaluator';
import { useOptionalStore } from '../shared/useExternalStore';

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
}

const THREAD_KEY = 'thread_v1';

export default function AssistantApp({ sdk }: { sdk: ToolboxSDK }) {
  const registryState = useOptionalStore(
    sdk.system?.registry?.store,
    {} as Record<string, InstalledAppRecord>,
  );

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      role: 'assistant',
      text: 'Toolbox Assistant is ready. Type "help" to view available workspace commands (apps, open, files, calc, windows, status).',
    },
  ]);
  const [input, setInput] = useState('');

  const persistMessages = useCallback(
    (next: ChatMessage[]) => {
      setMessages(next);
      void sdk.storage.set(THREAD_KEY, next).catch(() => {});
    },
    [sdk.storage],
  );

  const handlePrompt = useCallback(
    async (rawText: string): Promise<string> => {
      const prompt = rawText.trim();
      const lower = prompt.toLowerCase();
      let reply = '';

      if (lower === 'help') {
        reply =
          'Available commands: "apps" (list installed applications), "open <app>" (launch an app), "files [path]" (list files in directory), "calc <expression>" (evaluate math), "windows" (list running instances), "status" (workspace summary).';
      } else if (lower === 'apps' || lower === 'list apps') {
        const list = Object.values(registryState)
          .filter((r) => r.enabled)
          .map((r) => `${r.manifest.name} (${r.manifest.id})`)
          .sort();
        reply = `Installed applications (${list.length}): ${list.join(', ')}.`;
      } else if (lower === 'windows') {
        const procs = sdk.system?.processes?.list() || [];
        if (procs.length === 0) {
          reply = 'No application windows are currently open.';
        } else {
          reply = `Running applications (${procs.length}): ${procs
            .map((p) => `${p.appName} [${p.status}]`)
            .join(', ')}.`;
        }
      } else if (lower === 'files' || lower.startsWith('files ')) {
        const targetPath = prompt.slice(5).trim() || '/home';
        try {
          const items = await sdk.fs.readdir(targetPath);
          if (items.length === 0) {
            reply = `${targetPath} is empty.`;
          } else {
            const formatted = items
              .map((entry) => (entry.kind === 'directory' ? `${entry.name}/` : entry.name))
              .join(', ');
            reply = `${targetPath} (${items.length}): ${formatted}`;
          }
        } catch (err) {
          reply = err instanceof Error ? err.message : `Unable to read ${targetPath}.`;
        }
      } else if (lower === 'status') {
        const total = Object.keys(registryState).length;
        const sysCount = Object.values(registryState).filter(
          (r) => r.manifest.class === 'system',
        ).length;
        const thirdParty = total - sysCount;
        const procCount = sdk.system?.processes?.list().length ?? 0;
        reply = `Environment active. ${total} applications installed (${sysCount} system, ${thirdParty} community/private), ${procCount} running.`;
      } else if (lower.startsWith('open ')) {
        const target = prompt.slice(5).trim().toLowerCase();
        const match = Object.values(registryState).find(
          (r) =>
            r.enabled &&
            (r.manifest.id.toLowerCase() === target ||
              r.manifest.name.toLowerCase().includes(target) ||
              r.manifest.shortName.toLowerCase() === target),
        );
        if (!match) {
          reply = `Could not find an installed application matching "${prompt.slice(5).trim()}".`;
        } else if (sdk.system?.launchApp) {
          await sdk.system.launchApp(match.manifest.id);
          reply = `Opened ${match.manifest.name}.`;
        } else {
          reply = `Matched ${match.manifest.name}, but application launching is unavailable.`;
        }
      } else if (lower.startsWith('calc ')) {
        const expr = prompt.slice(5).trim();
        try {
          try {
            const dispatched = (await sdk.intents.dispatch(
              'calculate',
              { expression: expr },
              'com.toolbox.calculator',
            )) as { formatted?: string } | null;
            reply = dispatched?.formatted
              ? `${expr} = ${dispatched.formatted}`
              : `${expr} = ${evaluateExpression(expr).formatted}`;
          } catch {
            reply = `${expr} = ${evaluateExpression(expr).formatted}`;
          }
        } catch (err) {
          reply = err instanceof Error ? err.message : 'Unable to evaluate expression.';
        }
      } else {
        reply =
          'Unrecognized command. Type "help" to see supported commands (apps, open, files, calc, windows, status).';
      }

      const now = Date.now();
      persistMessages([
        ...messages,
        { id: now, role: 'user', text: prompt },
        { id: now + 1, role: 'assistant', text: reply },
      ]);
      return reply;
    },
    [messages, persistMessages, registryState, sdk.fs, sdk.intents, sdk.system],
  );

  useEffect(() => {
    void sdk.storage
      .get<ChatMessage[]>(THREAD_KEY)
      .then((saved) => {
        if (Array.isArray(saved) && saved.length > 0) setMessages(saved);
      })
      .catch(() => {});

    const offIntent = sdk.intents.onHandle('ask-assistant', async (payload) => {
      const prompt =
        typeof payload === 'string'
          ? payload
          : payload && typeof payload === 'object' && typeof (payload as { prompt?: unknown }).prompt === 'string'
            ? (payload as { prompt: string }).prompt
            : '';
      if (!prompt.trim()) return { reply: 'Empty prompt.' };
      const reply = await handlePrompt(prompt);
      return { reply };
    });

    sdk.lifecycle.ready();
    return () => offIntent();
  }, [handlePrompt, sdk]);

  const submit = async () => {
    const clean = input.trim();
    if (!clean) return;
    setInput('');
    await handlePrompt(clean);
  };

  return (
    <div className="tb-app">
      <div className="tb-app-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Icon name="assistant" size={15} />
          <strong>Assistant</strong>
          <Badge>local workspace</Badge>
        </div>
        <Button
          size="sm"
          style={{ marginLeft: 'auto' }}
          onClick={() => {
            persistMessages([
              {
                id: Date.now(),
                role: 'assistant',
                text: 'Thread cleared. Type "help" to list local workspace commands.',
              },
            ]);
          }}
        >
          Clear Thread
        </Button>
      </div>

      <div
        className="tb-app-main"
        style={{ padding: 12, gap: 10 }}
        aria-label="Assistant messages"
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            style={{
              alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '88%',
              padding: '8px 11px',
              borderRadius: 'var(--tb-radius-md)',
              border: '1px solid var(--tb-border)',
              background: msg.role === 'user' ? 'var(--tb-accent)' : 'var(--tb-surface-alt)',
              color: msg.role === 'user' ? 'var(--tb-accent-fg)' : 'var(--tb-text)',
              lineHeight: 1.45,
            }}
          >
            {msg.text}
          </div>
        ))}
      </div>

      <div className="tb-app-toolbar" style={{ borderTop: '1px solid var(--tb-border)', borderBottom: 'none' }}>
        <Input
          placeholder="Ask Assistant or run a workspace command..."
          aria-label="Assistant prompt input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          style={{ flex: 1 }}
        />
        <Button variant="primary" onClick={() => void submit()}>
          Send
        </Button>
      </div>
    </div>
  );
}
