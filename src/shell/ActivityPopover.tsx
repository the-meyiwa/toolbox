import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import { useStore } from './useStore';

export interface ActivityPopoverProps {
  open: boolean;
  closing?: boolean;
  kernel: ToolboxKernel;
  onClose: () => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ActivityPopover({ open, closing = false, kernel, onClose }: ActivityPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const tasks = useStore(kernel.activity.store);
  const clipHistory = useStore(kernel.clipboard.historyStore);
  const [tab, setTab] = useState<'tasks' | 'clipboard'>('tasks');
  const [clipQuery, setClipQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(target) && !target.closest('[data-activity-trigger]')) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose]);

  if (!open && !closing) return null;

  const filteredClips = clipQuery.trim()
    ? clipHistory.filter((c) => c.text.toLowerCase().includes(clipQuery.trim().toLowerCase()))
    : clipHistory;

  return (
    <div
      ref={ref}
          className={`tb-popover tb-popover--right ${closing ? 'is-closing' : ''}`}
          role="dialog"
          aria-label="Activity and Clipboard History"
      style={{ width: 340 }}
    >
      <div
        className="tb-popover-section"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
      >
        <div style={{ display: 'flex', gap: 4 }}>
          <Button
            size="sm"
            variant={tab === 'tasks' ? 'primary' : 'ghost'}
            onClick={() => setTab('tasks')}
          >
            <Icon name="activity" size={12} />
            <span>Tasks ({tasks.length})</span>
          </Button>
          <Button
            size="sm"
            variant={tab === 'clipboard' ? 'primary' : 'ghost'}
            onClick={() => setTab('clipboard')}
          >
            <Icon name="clipboard" size={12} />
            <span>Clipboard ({clipHistory.length})</span>
          </Button>
        </div>
        {tab === 'tasks' && tasks.some((t) => t.status !== 'running') ? (
          <Button size="sm" variant="ghost" onClick={() => kernel.activity.clearCompleted()}>
            Clear
          </Button>
        ) : null}
        {tab === 'clipboard' && clipHistory.length > 0 ? (
          <Button size="sm" variant="ghost" onClick={() => kernel.clipboard.clearHistory()}>
            Clear
          </Button>
        ) : null}
      </div>

      {tab === 'tasks' ? (
        <div className="tb-popover-section" style={{ maxHeight: 320, overflowY: 'auto' }}>
          {tasks.length === 0 ? (
            <div style={{ padding: '16px 6px', fontSize: 12, color: 'var(--tb-text-secondary)' }}>
              No recent Toolbox background tasks. Installations, file operations, and session tasks
              appear here automatically.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {tasks.map((task) => (
                <div
                  key={task.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--tb-radius-sm)',
                    border: '1px solid var(--tb-border-subtle)',
                    background: 'var(--tb-surface-alt)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {task.title}
                    </strong>
                    <Badge
                      tone={
                        task.status === 'completed'
                          ? 'ok'
                          : task.status === 'failed'
                            ? 'danger'
                            : 'neutral'
                      }
                    >
                      {task.status}
                    </Badge>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--tb-text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{task.appName}</span>
                    <span>{formatTime(task.completedAt || task.startedAt)}</span>
                  </div>
                  {task.detail ? (
                    <div style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>{task.detail}</div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="tb-popover-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Input
            value={clipQuery}
            onChange={(e) => setClipQuery(e.target.value)}
            aria-label="Search clipboard history"
          />
          <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {filteredClips.length === 0 ? (
              <div style={{ padding: '12px 4px', fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                {clipHistory.length === 0
                  ? 'Items copied within Toolbox appear here. Host OS clipboard outside Toolbox is not monitored.'
                  : 'No clipboard items match your search.'}
              </div>
            ) : (
              filteredClips.map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--tb-radius-sm)',
                    border: '1px solid var(--tb-border-subtle)',
                    background: 'var(--tb-surface-alt)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      fontFamily: 'var(--tb-font-mono)',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      maxHeight: 54,
                      overflow: 'hidden',
                    }}
                  >
                    {item.text}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: 10.5, color: 'var(--tb-text-muted)' }}>
                      {item.source} · {formatTime(item.at)}
                    </span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void kernel.clipboard.copyFromHistory(item.id)}
                        title="Copy again"
                        aria-label="Copy again"
                      >
                        <Icon name="copy" size={12} />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => kernel.clipboard.removeHistoryItem(item.id)}
                        title="Remove item"
                        aria-label="Remove item"
                      >
                        <Icon name="close" size={12} />
                      </Button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
