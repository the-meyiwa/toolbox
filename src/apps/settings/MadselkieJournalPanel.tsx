import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import type { AuthService } from '@kernel/auth/auth-service';
import {
  deleteJournalEntry,
  estimateReadingTime,
  JOURNAL_CATEGORIES,
  journalSectionsToMarkdown,
  listJournalEntries,
  saveJournalEntry,
  slugifyTitle,
  type JournalCategory,
  type JournalRecord,
} from '@kernel/madselkie/journal-service';

interface MadselkieJournalPanelProps {
  auth: AuthService;
}

interface EditorState {
  id?: string;
  title: string;
  slug: string;
  slugTouched: boolean;
  category: JournalCategory;
  readingTime: string;
  excerpt: string;
  coverImageUrl: string;
  coverImageAlt: string;
  bodyMarkdown: string;
  published: boolean;
}

function createEmptyEditor(): EditorState {
  return {
    title: '',
    slug: '',
    slugTouched: false,
    category: 'Engineering',
    readingTime: '',
    excerpt: '',
    coverImageUrl: '',
    coverImageAlt: '',
    bodyMarkdown: '',
    published: true,
  };
}

function recordToEditor(record: JournalRecord): EditorState {
  return {
    id: record.id,
    title: record.title,
    slug: record.slug,
    slugTouched: true,
    category: record.category,
    readingTime: record.readingTime,
    excerpt: record.excerpt,
    coverImageUrl: record.coverImageUrl,
    coverImageAlt: record.coverImageAlt,
    bodyMarkdown: journalSectionsToMarkdown(record.body),
    published: record.published,
  };
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function MadselkieJournalPanel({ auth }: MadselkieJournalPanelProps) {
  const [entries, setEntries] = useState<JournalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState>(createEmptyEditor);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await listJournalEntries(auth);
      setEntries(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Journal entries.');
    } finally {
      setLoading(false);
    }
  }, [auth]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  const handleSave = async (publishNow: boolean) => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const saved = await saveJournalEntry(auth, {
        id: editor.id,
        title: editor.title,
        slug: editor.slug || slugifyTitle(editor.title),
        excerpt: editor.excerpt,
        category: editor.category,
        readingTime: editor.readingTime || estimateReadingTime(editor.bodyMarkdown),
        published: publishNow,
        coverImageUrl: editor.coverImageUrl,
        coverImageAlt: editor.coverImageAlt,
        bodyMarkdown: editor.bodyMarkdown,
      });

      setEntries((prev) => {
        const exists = prev.some((item) => item.id === saved.id);
        return exists
          ? prev.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...prev];
      });
      setEditor(recordToEditor(saved));
      setStatusMsg(
        publishNow
          ? `Published "${saved.title}" to Madselkie Journal.`
          : `Saved "${saved.title}" as a draft.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save Journal entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (record: JournalRecord) => {
    setDeletingId(record.id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteJournalEntry(auth, record.id);
      setEntries((prev) => prev.filter((item) => item.id !== record.id));
      if (editor.id === record.id) {
        setEditor(createEmptyEditor());
      }
      setStatusMsg(`Deleted "${record.title}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete Journal entry.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="tb-settings-section">
      <div className="tb-settings-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <strong>Madselkie Journal</strong>
            <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
              Write and publish articles directly to madselkie.com/journal.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              size="sm"
              onClick={() => {
                setEditor(createEmptyEditor());
                setStatusMsg(null);
                setErrorMsg(null);
              }}
            >
              <Icon name="plus" size={12} />
              <span>New Entry</span>
            </Button>
            <Button size="sm" onClick={() => void loadEntries()} disabled={loading}>
              <Icon name="refresh" size={12} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {statusMsg ? (
          <div style={{ fontSize: 12, color: 'var(--tb-accent)' }}>{statusMsg}</div>
        ) : null}
        {errorMsg ? (
          <div style={{ fontSize: 12, color: 'var(--tb-danger)' }}>{errorMsg}</div>
        ) : null}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--tb-text-secondary)' }}>Title</span>
              <Input
                value={editor.title}
                placeholder="Why we build local-first tools"
                onChange={(e) => {
                  const title = e.target.value;
                  setEditor((prev) => ({
                    ...prev,
                    title,
                    slug: prev.slugTouched ? prev.slug : slugifyTitle(title),
                  }));
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--tb-text-secondary)' }}>Slug</span>
              <Input
                value={editor.slug}
                placeholder="why-we-build-local-first-tools"
                onChange={(e) =>
                  setEditor((prev) => ({
                    ...prev,
                    slug: e.target.value,
                    slugTouched: true,
                  }))
                }
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--tb-text-secondary)' }}>Category</span>
              <select
                value={editor.category}
                onChange={(e) =>
                  setEditor((prev) => ({
                    ...prev,
                    category: e.target.value as JournalCategory,
                  }))
                }
                style={{
                  height: 32,
                  padding: '0 10px',
                  borderRadius: 'var(--tb-radius-sm)',
                  border: '1px solid var(--tb-border)',
                  background: 'var(--tb-surface-2)',
                  color: 'var(--tb-text)',
                  fontSize: 12.5,
                }}
              >
                {JOURNAL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--tb-text-secondary)' }}>Reading Time (optional)</span>
              <Input
                value={editor.readingTime}
                placeholder={estimateReadingTime(editor.bodyMarkdown || 'sample')}
                onChange={(e) =>
                  setEditor((prev) => ({ ...prev, readingTime: e.target.value }))
                }
              />
            </label>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span style={{ color: 'var(--tb-text-secondary)' }}>Excerpt</span>
            <Input
              value={editor.excerpt}
              placeholder="A concise summary shown in the Journal index."
              onChange={(e) => setEditor((prev) => ({ ...prev, excerpt: e.target.value }))}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--tb-text-secondary)' }}>Cover Image URL (optional)</span>
              <Input
                value={editor.coverImageUrl}
                placeholder="https://..."
                onChange={(e) =>
                  setEditor((prev) => ({ ...prev, coverImageUrl: e.target.value }))
                }
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--tb-text-secondary)' }}>Cover Alt Text (optional)</span>
              <Input
                value={editor.coverImageAlt}
                placeholder="Brief description of cover image"
                onChange={(e) =>
                  setEditor((prev) => ({ ...prev, coverImageAlt: e.target.value }))
                }
              />
            </label>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span style={{ color: 'var(--tb-text-secondary)' }}>
              Body (use ## for headings, blank lines for paragraphs, ``` for code blocks)
            </span>
            <textarea
              rows={10}
              value={editor.bodyMarkdown}
              placeholder={'## Starting from friction\n\nWrite your article here...'}
              onChange={(e) =>
                setEditor((prev) => ({ ...prev, bodyMarkdown: e.target.value }))
              }
              style={{
                width: '100%',
                padding: 10,
                borderRadius: 'var(--tb-radius-sm)',
                border: '1px solid var(--tb-border)',
                background: 'var(--tb-surface-2)',
                color: 'var(--tb-text)',
                fontFamily: 'var(--tb-font-mono)',
                fontSize: 12.5,
                lineHeight: 1.55,
                resize: 'vertical',
              }}
            />
          </label>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Button
              size="sm"
              variant="primary"
              disabled={saving}
              onClick={() => void handleSave(true)}
            >
              {saving ? 'Saving...' : editor.id ? 'Update & Publish' : 'Publish'}
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={() => void handleSave(false)}
            >
              Save Draft
            </Button>
            {editor.id ? (
              <a
                href={`https://madselkie.com/journal/read?slug=${encodeURIComponent(editor.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: 12, color: 'var(--tb-text-secondary)', marginLeft: 'auto' }}
              >
                Open on madselkie.com
              </a>
            ) : null}
          </div>
        </div>
      </div>

      <div className="tb-settings-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>Existing Entries</strong>
          <span style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {loading ? (
          <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>Loading entries...</div>
        ) : entries.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
            No entries published yet. Write your first dispatch above.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {entries.map((item) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 'var(--tb-radius-sm)',
                  border:
                    editor.id === item.id
                      ? '1px solid var(--tb-accent)'
                      : '1px solid var(--tb-border-subtle)',
                  background: 'var(--tb-surface-2)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 12.5 }}>{item.title}</strong>
                    <Badge tone={item.published ? 'ok' : 'neutral'}>
                      {item.published ? 'Published' : 'Draft'}
                    </Badge>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)', marginTop: 2 }}>
                    {item.category} · {formatDate(item.publishedAt)} · /{item.slug}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditor(recordToEditor(item));
                      setStatusMsg(null);
                      setErrorMsg(null);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={deletingId === item.id}
                    onClick={() => void handleDelete(item)}
                  >
                    {deletingId === item.id ? 'Deleting...' : 'Delete'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
