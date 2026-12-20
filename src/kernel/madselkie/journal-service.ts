import { getSupabaseEnv, type AuthService } from '../auth/auth-service';

export const JOURNAL_OWNER_EMAIL = 'meyigbenee@icloud.com';

export const JOURNAL_CATEGORIES = [
  'Engineering',
  'Product',
  'Experiments',
  'Architecture',
  'Notes',
] as const;

export type JournalCategory = (typeof JOURNAL_CATEGORIES)[number];

export interface JournalSection {
  heading?: string;
  paragraphs: string[];
  code?: {
    language: string;
    content: string;
  };
}

export interface JournalRecord {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: JournalCategory;
  readingTime: string;
  publishedAt: string;
  published: boolean;
  coverImageUrl: string;
  coverImageAlt: string;
  body: JournalSection[];
  updatedAt: string;
}

export interface JournalDraftInput {
  id?: string;
  slug: string;
  title: string;
  excerpt: string;
  category: JournalCategory;
  readingTime?: string;
  published: boolean;
  coverImageUrl?: string;
  coverImageAlt?: string;
  bodyMarkdown: string;
}

interface RawJournalRow {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: JournalCategory;
  reading_time: string;
  published_at: string;
  published: boolean;
  cover_image_url: string | null;
  cover_image_alt: string | null;
  body: JournalSection[] | null;
  updated_at: string;
}

export function isJournalOwner(email?: string | null): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === JOURNAL_OWNER_EMAIL;
}

export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function estimateReadingTime(markdown: string): string {
  const words = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const minutes = Math.max(1, Math.round(words / 220));
  return `${minutes} min read`;
}

export function markdownToJournalSections(markdown: string): JournalSection[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: JournalSection[] = [];
  let current: JournalSection = { paragraphs: [] };
  let paragraphBuffer: string[] = [];
  let inCode = false;
  let codeLang = 'text';
  let codeLines: string[] = [];

  const flushParagraph = () => {
    const text = paragraphBuffer.join(' ').trim();
    if (text) {
      current.paragraphs.push(text);
    }
    paragraphBuffer = [];
  };

  const pushCurrentIfNotEmpty = () => {
    flushParagraph();
    if (current.heading || current.paragraphs.length > 0 || current.code) {
      sections.push(current);
      current = { paragraphs: [] };
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      if (!inCode) {
        flushParagraph();
        inCode = true;
        codeLang = trimmed.slice(3).trim() || 'text';
        codeLines = [];
      } else {
        inCode = false;
        const content = codeLines.join('\n').trimEnd();
        if (content) {
          if (current.code) {
            pushCurrentIfNotEmpty();
          }
          current.code = { language: codeLang, content };
        }
        codeLines = [];
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      pushCurrentIfNotEmpty();
      current.heading = headingMatch[1]!.trim();
      continue;
    }

    if (!trimmed) {
      flushParagraph();
      continue;
    }

    paragraphBuffer.push(trimmed);
  }

  pushCurrentIfNotEmpty();
  return sections;
}

export function journalSectionsToMarkdown(sections: JournalSection[]): string {
  const blocks: string[] = [];
  for (const section of sections) {
    if (section.heading) {
      blocks.push(`## ${section.heading}`);
    }
    for (const p of section.paragraphs) {
      if (p.trim()) blocks.push(p.trim());
    }
    if (section.code?.content) {
      blocks.push(`\`\`\`${section.code.language || ''}\n${section.code.content}\n\`\`\``);
    }
  }
  return blocks.join('\n\n');
}

function mapRow(row: RawJournalRow): JournalRecord {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    category: row.category,
    readingTime: row.reading_time || '4 min read',
    publishedAt: row.published_at,
    published: Boolean(row.published),
    coverImageUrl: row.cover_image_url || '',
    coverImageAlt: row.cover_image_alt || '',
    body: Array.isArray(row.body) ? row.body : [],
    updatedAt: row.updated_at,
  };
}

async function getAuthorizedHeaders(auth: AuthService): Promise<{
  url: string;
  headers: Record<string, string>;
}> {
  const user = auth.store.getState().user;
  if (!user || !isJournalOwner(user.email)) {
    throw new Error('Only the authorized studio account can manage Journal entries.');
  }
  const token = await auth.ensureValidAccessToken();
  if (!token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey) {
    throw new Error('Publishing service is not configured in this environment.');
  }
  return {
    url,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  };
}

function parseErrorMessage(raw: unknown, fallback: string): string {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) {
      if (obj.message.includes('madselkie_journal_entries')) {
        return 'The Journal storage table is not set up yet. Run the Journal setup script first.';
      }
      if (obj.message.includes('duplicate key') || obj.code === '23505') {
        return 'An entry with that slug already exists. Choose a different slug.';
      }
      return obj.message;
    }
  }
  return fallback;
}

export async function listJournalEntries(auth: AuthService): Promise<JournalRecord[]> {
  const { url, headers } = await getAuthorizedHeaders(auth);
  const res = await fetch(
    `${url}/rest/v1/madselkie_journal_entries?select=*&order=published_at.desc`,
    { headers },
  );
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    throw new Error(parseErrorMessage(data, 'Could not load Journal entries.'));
  }
  return Array.isArray(data) ? (data as RawJournalRow[]).map(mapRow) : [];
}

export async function saveJournalEntry(
  auth: AuthService,
  input: JournalDraftInput,
): Promise<JournalRecord> {
  const { url, headers } = await getAuthorizedHeaders(auth);
  const title = input.title.trim();
  const slug = slugifyTitle(input.slug || title);
  const excerpt = input.excerpt.trim();
  const sections = markdownToJournalSections(input.bodyMarkdown);

  if (!title) throw new Error('Please enter a title.');
  if (!slug) throw new Error('Please enter a valid slug.');
  if (!excerpt) throw new Error('Please enter a short excerpt.');
  if (sections.length === 0) throw new Error('Please write the article body.');

  const payload = {
    slug,
    title,
    excerpt,
    category: input.category,
    reading_time: (input.readingTime || '').trim() || estimateReadingTime(input.bodyMarkdown),
    published: input.published,
    cover_image_url: input.coverImageUrl?.trim() || null,
    cover_image_alt: input.coverImageAlt?.trim() || null,
    body: sections,
    author_email: JOURNAL_OWNER_EMAIL,
  };

  const isUpdate = Boolean(input.id);
  const endpoint = isUpdate
    ? `${url}/rest/v1/madselkie_journal_entries?id=eq.${encodeURIComponent(input.id!)}`
    : `${url}/rest/v1/madselkie_journal_entries`;

  const res = await fetch(endpoint, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      ...headers,
      Prefer: 'return=representation',
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    throw new Error(parseErrorMessage(data, 'Could not save the Journal entry.'));
  }

  const rows = Array.isArray(data) ? (data as RawJournalRow[]) : [];
  if (!rows[0]) {
    throw new Error('Entry saved, but the updated record could not be read back.');
  }
  return mapRow(rows[0]);
}

export async function deleteJournalEntry(auth: AuthService, id: string): Promise<void> {
  const { url, headers } = await getAuthorizedHeaders(auth);
  const res = await fetch(
    `${url}/rest/v1/madselkie_journal_entries?id=eq.${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers,
    },
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as unknown;
    throw new Error(parseErrorMessage(data, 'Could not delete the Journal entry.'));
  }
}
