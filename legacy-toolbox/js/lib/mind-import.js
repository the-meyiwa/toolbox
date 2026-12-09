/* ============================================================
   TOOLBOX — Mind Context Import & Intelligent Reasoning

   Brings context from other AI chatbots (ChatGPT, Claude, Gemini,
   Copilot, Perplexity, DeepSeek — exported memories, custom
   instructions, profile summaries, JSON exports, or conversation
   excerpts) into Mind.

   Rather than dumping raw lines into a flat list, this module
   reasons through the imported context alongside how Mind is
   already arranged:
     1. Parses JSON exports (ChatGPT memories/conversations, Claude
        memories, structured entry lists) or free-form Markdown /
        bulleted text.
     2. Filters out secrets, credentials, ephemeral chit-chat, and
        one-off task instructions.
     3. Classifies every durable item by its specific Mind Kind
        (from the 300+ kinds in mind-kinds.js, or defines a custom
        kind when appropriate), assigns an calibrated importance
        score (0.35–0.95) and confidence score, extracts structured
        properties (e.g. role, company, birthday, genre, author,
        favorite), and chooses or creates the right Room.
     4. Creates Desk groupings inside rooms when 3+ imported items
        form a natural sub-cluster, and proposes/links semantic
        relationships between related entities (e.g. Person → works
        with → Company, Project → uses → Programming language).
     5. Deduplicates and supersedes outdated memories when newer
        facts update an existing record.
   ============================================================ */

import {
  readMind,
  withMindWrite,
  mindAccountKey,
  upsertMindEntity,
  addMindRoom,
  addMindMembership,
  addMindSource,
  relateMindEntities,
  addMindSuggestion,
  supersedeMindEntity,
  roomEntities,
  mindKinds,
} from './mind-store.js';
import { inspectMind, fileInMind, readFact } from './mind-organizer.js';
import { resolveKind, canonicalKind, kindInfo, suggestKinds, canonicalKey } from './mind-kinds.js';

const SECRET_RE = /\b(password|passcode|passphrase|pin|cvv|otp|card number|account number|bvn|nin|ssn|private[ _-]?key|secret[ _-]?key|api[ _-]?key|access[ _-]?token|seed phrase)\b|\b\d{12,19}\b|sk-[a-zA-Z0-9_-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/i;

const slug = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
const clampScore = (v, fallback = 0.65) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0.1, Math.min(1, Math.round(n * 100) / 100)) : fallback;
};

/* ---------------- Portable Export Prompt for Other Chatbots ---------------- */

export function externalMindExportPrompt(targetChatbot = 'another AI chatbot') {
  return `Please create a comprehensive, structured summary of everything you know about me from our past conversations, saved memories, and custom instructions so I can import it into Toolbox Mind (my personal knowledge graph).

Organize everything you know into specific, durable entities and facts across these areas where applicable:
1. Identity & Background: my name, profession/role, education, location, languages, and core bio facts.
2. People & Relationships: family, partner, friends, colleagues, mentors, clients (and their relationship to me).
3. Projects, Work & Goals: active projects, businesses, courses, career goals, and responsibilities.
4. Skills & Technology: programming languages, tools, software, devices, instruments, or domain expertise I use.
5. Tastes & Favorites: favorite songs, music artists, movies, TV shows, books, dishes, places, hobbies, and sports.
6. Communication & Answer Preferences: how I prefer responses (tone, brevity, formatting, units, currency, language).
7. Important Dates & Routines: birthdays, anniversaries, recurring routines, or milestones (use YYYY-MM-DD when known).

Rules:
- Exclude passwords, API keys, financial account numbers, or temporary one-off tasks.
- Distinguish explicit facts I told you ("explicit") from patterns you inferred ("learned").
- Rate each item's long-term importance from 0.40 (minor detail) to 0.95 (core identity, key project, major preference).
- Include connections between items where clear (e.g. a project and the tech stack it uses).

Reply with JSON in this exact structure (or clear Markdown headings if you cannot output JSON):
{
  "source": "${targetChatbot}",
  "items": [
    {
      "name": "Concise entity or fact title",
      "kind": "Person | Colleague | Project | Skill | Software | Device | Song | Music artist | Movie | Book | Dish | Place | Goal | Routine | Memory | ...",
      "room": "Optional suggested area of life (e.g. Work, People, Music, Technology, Reading, Life)",
      "desk": "Optional sub-group inside the room if several items belong together",
      "importance": 0.85,
      "confidence": 0.95,
      "memoryType": "explicit",
      "favorite": false,
      "content": "Rich context, details, or why this matters",
      "properties": { "key": "value" },
      "relations": [{ "target": "Other item name", "type": "uses | part of | works with | related | knows" }]
    }
  ]
}`;
}

/* ---------------- Pre-Parser: Extracting Raw Statements / Objects ---------------- */

/**
 * Normalizes any chatbot input (ChatGPT JSON export, Claude memory dump,
 * structured JSON from our export prompt, or free-form Markdown/text)
 * into clean raw segments ready for reasoning.
 */
export function extractRawChatbotSegments(rawInput = '', sourceHint = 'External AI') {
  const raw = String(rawInput ?? '').trim();
  if (!raw) return { source: tidy(sourceHint) || 'External AI', structuredItems: [], segments: [] };
  if (raw.length > 250000) throw new Error('Context import exceeds 250,000 characters. Please import in smaller batches.');

  let source = tidy(sourceHint) || 'External AI';
  const body = raw.replace(/^```(?:json|markdown|md|txt)?\s*/i, '').replace(/\s*```$/i, '').trim();

  // Detect source chatbot from text if generic
  if (/^external ai$/i.test(source)) {
    if (/\bchatgpt|openai\b/i.test(body.slice(0, 600))) source = 'ChatGPT';
    else if (/\bclaude|anthropic\b/i.test(body.slice(0, 600))) source = 'Claude';
    else if (/\bgemini|bard|google ai\b/i.test(body.slice(0, 600))) source = 'Gemini';
    else if (/\bcopilot|bing\b/i.test(body.slice(0, 600))) source = 'Copilot';
    else if (/\bperplexity\b/i.test(body.slice(0, 600))) source = 'Perplexity';
    else if (/\bdeepseek\b/i.test(body.slice(0, 600))) source = 'DeepSeek';
  }

  // Try JSON parsing first
  if (body.startsWith('{') || body.startsWith('[')) {
    try {
      const parsed = JSON.parse(body);
      // 1. Direct structured Mind import JSON: { source, items: [...] }
      if (parsed && Array.isArray(parsed.items)) {
        if (parsed.source) source = tidy(parsed.source);
        return { source, structuredItems: parsed.items, segments: [] };
      }
      // 2. Study context JSON format: { sourceApplication, entries: [...] }
      if (parsed && Array.isArray(parsed.entries)) {
        if (parsed.sourceApplication) source = tidy(parsed.sourceApplication);
        const segments = parsed.entries
          .map(e => ({
            text: tidy(e.statement || e.observation || e.text || e.content || ''),
            category: tidy(e.category || ''),
            evidence: e.evidence,
            date: e.observedAt || e.observed_at || e.date || '',
          }))
          .filter(s => s.text && !SECRET_RE.test(s.text));
        return { source, structuredItems: [], segments };
      }
      // 3. Array of ChatGPT memories / conversation objects / strings
      if (Array.isArray(parsed)) {
        const structuredItems = [];
        const segments = [];
        for (const item of parsed.slice(0, 200)) {
          if (typeof item === 'string') {
            if (!SECRET_RE.test(item)) segments.push({ text: tidy(item) });
          } else if (item && typeof item === 'object') {
            if (item.name && (item.kind || item.type)) {
              structuredItems.push(item);
            } else if (item.mapping && typeof item.mapping === 'object') {
              // ChatGPT conversations.json export format
              source = source === 'External AI' ? 'ChatGPT' : source;
              const userMsgs = Object.values(item.mapping)
                .map(n => n?.message)
                .filter(m => m?.author?.role === 'user' && Array.isArray(m?.content?.parts))
                .map(m => m.content.parts.filter(p => typeof p === 'string').join(' ').trim())
                .filter(t => t.length >= 10 && t.length <= 1200 && !SECRET_RE.test(t));
              for (const msg of userMsgs.slice(-15)) {
                segments.push({ text: msg, category: item.title || '' });
              }
            } else {
              const text = tidy(item.content || item.memory || item.statement || item.text || item.fact || item.value || '');
              if (text && !SECRET_RE.test(text)) {
                segments.push({
                  text,
                  category: tidy(item.category || item.topic || item.tag || ''),
                  date: tidy(item.created_at || item.updated_at || item.date || ''),
                });
              }
            }
          }
        }
        return { source, structuredItems, segments };
      }
    } catch {
      // Fall through to line/section text parser
    }
  }

  // Parse Markdown / plain text / bulleted memory dumps (e.g. ChatGPT "Manage Memories" copy-paste)
  const segments = [];
  let currentHeading = '';
  const lines = body.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    // Skip ChatGPT memory UI noise ("Saved memory", "Delete", solitary dates)
    if (/^(saved memory|memory updated|delete|edit|manage memories|custom instructions)$/i.test(line)) continue;
    if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2},? \d{4}$/i.test(line)) continue;

    // Heading detection: "# Work", "## Music & Books", or "Projects:"
    const headingMatch = /^(?:#{1,6}\s+(.+)|([A-Z][A-Za-z0-9 &/_-]{2,48}):)$/.exec(line);
    if (headingMatch) {
      currentHeading = tidy(headingMatch[1] || headingMatch[2]);
      continue;
    }

    const cleaned = line
      .replace(/^[-*•‣⁃]\s+/, '')
      .replace(/^\d+[.)]\s+/, '')
      .replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, '')
      .trim();
    if (!cleaned || cleaned.length < 4 || SECRET_RE.test(cleaned)) continue;

    // Split multi-sentence paragraphs if they are long prose blocks
    if (cleaned.length > 260 && /[.!?;]\s+/.test(cleaned)) {
      const parts = cleaned.split(/(?<=[.!?])\s+(?=[A-Z])/);
      for (const p of parts) {
        const t = tidy(p);
        if (t.length >= 6 && !SECRET_RE.test(t)) {
          segments.push({ text: t, category: currentHeading });
        }
      }
    } else {
      segments.push({ text: cleaned, category: currentHeading });
    }
  }

  return { source, structuredItems: [], segments: segments.slice(0, 120) };
}

/* ---------------- Local Heuristic Reasoner (Fast, Deterministic Fallback & Pre-Classifier) ---------------- */

const HEURISTIC_PATTERNS = [
  // Answer / communication style preferences
  {
    re: /\b(?:prefers?|wants?|likes?|always use|never use|respond in|answer in|reply in|tone|concise|brief|bullet points?|step[- ]by[- ]step|british english|american english|naira|metric)\b/i,
    test: (s, cat) => /style|preference|communication|instruction|format|response/i.test(cat) || /\b(?:answers?|responses?|explanations?|bullet points?|concise|tone|format|english)\b/i.test(s),
    extract: (s) => ({
      name: s.length <= 72 ? s : `${s.slice(0, 68).trim()}…`,
      kind: 'Memory',
      room: '',
      importance: 0.85,
      confidence: 0.9,
      memoryType: 'explicit',
      content: s,
      properties: { origin: 'assistant', category: 'style' },
      isStyleMemory: true,
    }),
  },
  // Profession / Role / Work
  {
    re: /^(?:user\s+|the user\s+|they\s+|i\s+)?(?:works?\s+as|is\s+a|am\s+a|profession\s+is|role\s+is)\s+(?:an?\s+)?([^.,;]+?)(?:\s+(?:at|for|in)\s+([^.,;]+))?[.!]?$/i,
    extract: (s, m) => ({
      name: tidy(m[1]),
      kind: canonicalKind('Job') || 'Career',
      room: 'Work',
      importance: 0.88,
      confidence: 0.92,
      memoryType: 'explicit',
      content: s,
      properties: m[2] ? { company: tidy(m[2]) } : {},
      relations: m[2] ? [{ target: tidy(m[2]), targetKind: 'Company', type: 'works with' }] : [],
    }),
  },
  // Works at Company
  {
    re: /^(?:user\s+|the user\s+|they\s+|i\s+)?(?:works?\s+(?:at|for)|employed\s+(?:at|by)|runs?|founded)\s+([^.,;]+)[.!]?$/i,
    extract: (s, m) => ({
      name: tidy(m[1]),
      kind: canonicalKind('Company') || 'Company',
      room: 'Work',
      importance: 0.85,
      confidence: 0.9,
      memoryType: 'explicit',
      content: s,
      properties: {},
    }),
  },
  // Studies / University / Course
  {
    re: /^(?:user\s+|the user\s+|they\s+|i\s+)?(?:stud(?:y|ies|ying)|major(?:s|ing)\s+in|learning)\s+([^.,;]+?)(?:\s+at\s+([^.,;]+))?[.!]?$/i,
    extract: (s, m) => ({
      name: tidy(m[1]),
      kind: canonicalKind('Subject') || 'Subject',
      room: 'Learning',
      importance: 0.82,
      confidence: 0.9,
      memoryType: 'explicit',
      content: s,
      properties: m[2] ? { school: tidy(m[2]) } : {},
    }),
  },
  // Lives in / Location
  {
    re: /^(?:user\s+|the user\s+|they\s+|i\s+)?(?:lives?\s+in|is\s+based\s+in|located\s+in|stays?\s+in|from)\s+([^.,;]+)[.!]?$/i,
    extract: (s, m) => ({
      name: tidy(m[1]),
      kind: canonicalKind('City') || 'Place',
      room: 'Places',
      importance: 0.85,
      confidence: 0.92,
      memoryType: 'explicit',
      content: s,
      properties: { relationship: /from/i.test(s) ? 'origin' : 'residence' },
    }),
  },
  // Building / Working on a Project
  {
    re: /^(?:user\s+|the user\s+|they\s+|i\s+)?(?:is\s+|am\s+)?(?:building|developing|working\s+on|creating|maintaining|designing)\s+(?:.{0,50}?\b(?:called|named)\s+)?([^.,;]+)[.!]?$/i,
    extract: (s, m) => ({
      name: tidy(m[1]).slice(0, 90),
      kind: 'Project',
      room: 'Work',
      importance: 0.86,
      confidence: 0.88,
      memoryType: 'explicit',
      content: s,
      properties: { status: 'active' },
    }),
  },
  // Uses / Programs in Tech stack
  {
    re: /^(?:user\s+|the user\s+|they\s+|i\s+)?(?:uses?|codes?\s+in|programs?\s+(?:in|with)|works?\s+with)\s+([A-Za-z0-9+#., /&-]{2,70})[.!]?$/i,
    extract: (s, m) => ({
      name: tidy(m[1]),
      kind: canonicalKind('Skill') || 'Technology',
      room: 'Technology',
      importance: 0.72,
      confidence: 0.85,
      memoryType: 'explicit',
      content: s,
      properties: {},
    }),
  },
  // Allergy / Health fact
  {
    re: /^(?:user\s+|the user\s+|they\s+|i\s+)?(?:is\s+|am\s+)?allergic\s+to\s+([^.,;]+)[.!]?$/i,
    extract: (s, m) => ({
      name: `${tidy(m[1])} allergy`,
      kind: canonicalKind('Allergy') || 'Memory',
      room: 'Health',
      importance: 0.92,
      confidence: 0.95,
      memoryType: 'explicit',
      content: s,
      properties: { allergen: tidy(m[1]) },
    }),
  },
];

/**
 * Normalizes a single structured item (from model reasoning or structured JSON)
 * into a validated Mind plan entry.
 */
export function normalizeReasonedMindItem(raw, graph = readMind(), source = 'External AI') {
  if (!raw || typeof raw !== 'object') return null;
  const name = tidy(raw.name || raw.title || raw.subject || '').slice(0, 120);
  const content = tidy(raw.content || raw.statement || raw.text || raw.description || '').slice(0, 4000);
  if (!name && !content) return null;
  if (SECRET_RE.test(`${name} ${content} ${JSON.stringify(raw.properties || {})}`)) return null;

  const rawKind = tidy(raw.kind || raw.type || '');
  const resolved = resolveKind(rawKind);
  const kind = canonicalKind(rawKind) || (raw.isStyleMemory ? 'Memory' : 'Note');
  const info = kindInfo(kind, mindKinds(graph));

  const favorite = raw.favorite === true || raw.properties?.favorite === true;
  const importance = clampScore(
    raw.importance,
    favorite ? 0.82 : raw.isStyleMemory ? 0.85 : resolved ? 0.72 : 0.6,
  );
  const confidence = clampScore(
    raw.confidence,
    raw.evidence === 'inferred' || raw.memoryType === 'learned' ? 0.78 : 0.9,
  );
  const memoryType = ['explicit', 'learned', 'episodic'].includes(raw.memoryType)
    ? raw.memoryType
    : raw.evidence === 'inferred'
      ? 'learned'
      : 'explicit';

  const properties = {};
  if (raw.properties && typeof raw.properties === 'object' && !Array.isArray(raw.properties)) {
    for (const [k, v] of Object.entries(raw.properties)) {
      if (v == null || v === '' || SECRET_RE.test(String(v))) continue;
      properties[canonicalKey(k) === slug(k) ? String(k).trim() : canonicalKey(k)] = v;
    }
  }
  if (favorite) properties.favorite = true;
  if (source) properties.importedFrom = source;

  const room = tidy(raw.room || '') || (raw.isStyleMemory ? '' : info.room || 'Mind');
  const desk = tidy(raw.desk || '').slice(0, 80);

  const relations = (Array.isArray(raw.relations) ? raw.relations : [])
    .map(r => ({
      target: tidy(r?.target || r?.to || r?.name || ''),
      targetKind: tidy(r?.targetKind || r?.kind || ''),
      type: tidy(r?.type || r?.relation || 'related') || 'related',
    }))
    .filter(r => r.target && slug(r.target) !== slug(name || content));

  return {
    name: name || content.slice(0, 90),
    kind,
    room,
    desk,
    importance,
    confidence,
    memoryType,
    favorite,
    content: content || name,
    properties,
    relations,
    replaces: tidy(raw.replaces || ''),
    isStyleMemory: Boolean(raw.isStyleMemory || (kind === 'Memory' && properties.category === 'style')),
  };
}

/**
 * Deterministic local reasoning over segments when no model turn is provided
 * or when fast local classification succeeds.
 */
export function reasonSegmentsLocally(segments = [], graph = readMind(), source = 'External AI') {
  const items = [];
  for (const seg of segments) {
    const text = tidy(typeof seg === 'string' ? seg : seg?.text || '');
    const category = tidy(seg?.category || '');
    if (!text || SECRET_RE.test(text)) continue;

    // 1. Check existing readFact ("My favourite song is Danse Macabre", "My dog's name is Rex")
    const thirdPersonNormalized = text
      .replace(/^(?:the\s+)?user(?:'s)?\s+/i, 'My ')
      .replace(/^(?:the\s+)?user\s+(?:loves|likes|prefers|enjoys)\s+/i, 'I love ');
    const fact = readFact(text) || readFact(thirdPersonNormalized);
    if (fact && fact.kind && fact.name) {
      const normalized = normalizeReasonedMindItem({
        name: fact.name,
        kind: fact.kind,
        favorite: Boolean(fact.favorite),
        importance: fact.favorite ? 0.84 : 0.72,
        confidence: 0.9,
        memoryType: 'explicit',
        content: text,
      }, graph, source);
      if (normalized) { items.push(normalized); continue; }
    }

    // 2. Check heuristic patterns
    let matched = false;
    for (const pat of HEURISTIC_PATTERNS) {
      if (pat.test && !pat.test(text, category)) continue;
      const m = pat.re.exec(text);
      if (m) {
        const extracted = pat.extract(text, m, category);
        const normalized = normalizeReasonedMindItem(extracted, graph, source);
        if (normalized) {
          items.push(normalized);
          matched = true;
          break;
        }
      }
    }
    if (matched) continue;

    // 3. Check if segment has "Label: Value" structure (e.g. "Favorite book: Dune", "Dog: Rex")
    const kv = /^([A-Za-z][A-Za-z0-9 &/-]{1,36}):\s+(.{2,160})$/.exec(text);
    if (kv) {
      const rawLabel = tidy(kv[1]);
      const rawVal = tidy(kv[2]);
      const isFav = /\bfavou?rite\b/i.test(rawLabel);
      const cleanLabel = rawLabel.replace(/\b(?:my|user'?s?|favou?rite|current|preferred)\b/gi, '').trim() || rawLabel;
      const resolved = resolveKind(cleanLabel) || (category && resolveKind(category));
      if (resolved) {
        const normalized = normalizeReasonedMindItem({
          name: rawVal,
          kind: resolved.name,
          favorite: isFav,
          importance: isFav ? 0.84 : 0.74,
          confidence: 0.9,
          memoryType: 'explicit',
          content: `${rawLabel}: ${rawVal}`,
        }, graph, source);
        if (normalized) { items.push(normalized); continue; }
      }
    }

    // 4. Use category heading to infer kind or room if possible
    const catKind = category ? resolveKind(category) || suggestKinds(category, { limit: 1 })[0] : null;
    const normalized = normalizeReasonedMindItem({
      name: text.length <= 75 ? text.replace(/[.!?]+$/, '') : `${text.slice(0, 72).trim()}…`,
      kind: catKind ? catKind.name : 'Memory',
      room: catKind ? catKind.room : (category || 'Memories'),
      importance: 0.65,
      confidence: seg?.evidence === 'inferred' ? 0.75 : 0.85,
      memoryType: seg?.evidence === 'inferred' ? 'learned' : 'explicit',
      content: text,
    }, graph, source);
    if (normalized) items.push(normalized);
  }
  return items;
}

/* ---------------- AI Model Deep Reasoning Over Imported Context ---------------- */

const REASONING_SYSTEM_PROMPT = `You are the Mind Architect for Toolbox. The person is importing context from another AI chatbot into Mind (their personal knowledge graph and mind palace).

Your job is NOT to dump raw sentences in. You must reason through the imported context, look at how their Mind is already organized, and structure every durable piece of knowledge by:
1. **Specific Kind (\`kind\`)**: Pick the most accurate specific kind rather than generic "Note" or "Memory". Examples:
   - People: "Person", "Family member", "Partner", "Child", "Friend", "Colleague", "Client", "Mentor", "Teacher"
   - Work & Projects: "Project", "Company", "Job", "Career", "Goal", "Business", "Task", "Milestone"
   - Learning & Academia: "Subject", "Course", "Skill", "Learning preference", "Study method", "Book", "Research paper"
   - Technology: "Programming language", "Software", "Framework", "Device", "Laptop", "Phone", "Tool"
   - Music, Film & Culture: "Song", "Music artist", "Album", "Composer", "Instrument", "Movie", "TV show", "Anime", "Game"
   - Food, Health & Life: "Dish", "Restaurant", "Recipe", "Allergy", "Medication", "Routine", "Habit", "Hobby", "Pet", "Car", "City", "Place"
   - Communication / Answer style: use \`"kind": "Memory"\` and \`"isStyleMemory": true\` ONLY for how they want the Assistant to write/respond (e.g. "Prefers concise answers in British English").
2. **Room (\`room\`)**: Match an existing room in their Mind whenever it fits, or name a clean room ("Work", "People", "Technology", "Music", "Reading", "Film & TV", "Learning", "Places", "Food & drink", "Health", "Life").
3. **Desk (\`desk\`)**: When 3 or more items inside the same room naturally belong on a sub-desk (e.g. "Active Projects" in Work, "Tech Stack" in Technology, "Classical" in Music), give them a shared \`desk\` name. Otherwise leave \`desk\` empty.
4. **Importance (\`importance\`, 0.35 to 0.95)**:
   - 0.85–0.95: Core identity, profession, partner/family, major active projects, allergies, core response preferences, all-time favorites.
   - 0.65–0.84: Regular skills, tools, friends, colleagues, courses, favorite books/songs/movies, recurring routines.
   - 0.35–0.64: Minor historical mentions, peripheral facts, or older context.
5. **Confidence (\`confidence\`, 0.50 to 1.0)** & **Memory Type (\`memoryType\`)**:
   - \`"explicit"\` (confidence 0.90–1.0) when the person directly stated it.
   - \`"learned"\` (confidence 0.65–0.85) when inferred from patterns.
   - \`"episodic"\` when it records a specific dated life event or experience.
6. **Properties (\`properties\`)**: Extract structured key-value pairs that belong on the entity (e.g. \`{"role":"Senior Engineer","company":"Paystack"}\`, \`{"artist":"Camille Saint-Saëns","genre":"Classical"}\`, \`{"birthday":"1998-05-14"}\` in YYYY-MM-DD). Set \`"favorite": true\` for favorites.
7. **Relationships (\`relations\`)**: Connect related entities in the import or existing Mind! Each relation has \`{"target":"Exact Name of Other Entity","type":"related | part of | works with | uses | knows | inspired by | about"}\`.
8. **Superseding (\`replaces\`)**: If an imported fact updates or contradicts something listed in "Existing Mind Snapshot" (e.g. moved to a new city or changed jobs), set \`"replaces"\` to the old entity's name.

Skip ephemeral chatter, one-off prompts, and any secrets/passwords/API keys. Consolidate duplicate mentions of the same entity into one rich item.

Reply with JSON only:
{
  "summary": "1-2 sentence overview of how the context was reasoned through and organized",
  "items": [
    {
      "name": "Clean Entity Name",
      "kind": "Specific Kind",
      "room": "Room Name",
      "desk": "Optional Desk Name",
      "importance": 0.85,
      "confidence": 0.92,
      "memoryType": "explicit",
      "favorite": false,
      "isStyleMemory": false,
      "content": "Concise, durable context sentence(s)",
      "properties": {},
      "relations": [{ "target": "Other Entity Name", "type": "uses" }],
      "replaces": ""
    }
  ]
}`;

function parseModelJsonPlan(text) {
  const cleaned = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  if (start < 0) return null;
  for (let end = cleaned.lastIndexOf('}'); end > start; end = cleaned.lastIndexOf('}', end - 1)) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (parsed && Array.isArray(parsed.items)) return parsed;
    } catch {
      // try shorter slice
    }
  }
  return null;
}

/**
 * Reasons through raw chatbot context (using the model when `turn` is provided,
 * falling back to or combining with deterministic local reasoning) and produces
 * a complete, inspectable organization plan before or during filing.
 */
export async function reasonExternalContextForMind(rawInput, {
  source = 'External AI',
  graph = readMind(),
  turn = null,
  turnId = '',
  signal,
} = {}) {
  const extracted = extractRawChatbotSegments(rawInput, source);
  const resolvedSource = extracted.source;

  // If the input already contained pre-structured items, normalize them directly
  let items = extracted.structuredItems
    .map(it => normalizeReasonedMindItem(it, graph, resolvedSource))
    .filter(Boolean);

  if (extracted.segments.length) {
    let modelItems = null;
    let modelSummary = '';

    if (typeof turn === 'function') {
      try {
        const snapshot = inspectMind(graph);
        const existingRooms = snapshot.rooms.map(r => `${r.name} (${r.count} items: ${r.examples.join(', ')})`).join('; ') || 'none yet';
        const existingEntities = graph.entities
          .filter(e => e.status === 'active' && e.type !== 'Desk')
          .slice(-60)
          .map(e => `- ${e.name} [${e.type}]${e.content ? `: ${String(e.content).slice(0, 90)}` : ''}`)
          .join('\n') || '- (empty)';
        const segmentText = extracted.segments
          .slice(0, 90)
          .map((s, i) => `${i + 1}. ${s.category ? `[${s.category}] ` : ''}${s.text}`)
          .join('\n');

        const userPrompt =
          `Source AI Chatbot: ${resolvedSource}\n` +
          `Existing Mind Rooms: ${existingRooms}\n` +
          `Existing Mind Snapshot:\n${existingEntities}\n\n` +
          `Imported Context to Reason Through & Organize:\n${segmentText}`;

        const res = await turn({
          messages: [
            { role: 'system', content: REASONING_SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
          mode: 'quick',
          turnId: turnId || undefined,
          signal,
        });
        const replyText = res?.text ?? res?.content ?? (typeof res === 'string' ? res : '');
        const parsed = parseModelJsonPlan(replyText);
        if (parsed && parsed.items.length) {
          modelSummary = tidy(parsed.summary || '');
          modelItems = parsed.items
            .map(it => normalizeReasonedMindItem(it, graph, resolvedSource))
            .filter(Boolean);
        }
      } catch {
        // Fallback seamlessly to local reasoner if offline or quota reached
      }
    }

    const reasoned = modelItems && modelItems.length
      ? modelItems
      : reasonSegmentsLocally(extracted.segments, graph, resolvedSource);
    items.push(...reasoned);

    // Deduplicate items by (slug(kind), slug(name)) while merging properties & relations
    const mergedMap = new Map();
    for (const item of items) {
      const key = `${slug(item.kind)}:${slug(item.name)}`;
      const prior = mergedMap.get(key);
      if (!prior) {
        mergedMap.set(key, item);
      } else {
        prior.importance = Math.max(prior.importance, item.importance);
        prior.confidence = Math.max(prior.confidence, item.confidence);
        prior.favorite = prior.favorite || item.favorite;
        if (item.content && !prior.content.includes(item.content)) {
          prior.content = `${prior.content}. ${item.content}`.slice(0, 4000);
        }
        prior.properties = { ...prior.properties, ...item.properties };
        if (item.desk && !prior.desk) prior.desk = item.desk;
        const relKeys = new Set(prior.relations.map(r => `${slug(r.target)}:${slug(r.type)}`));
        for (const r of item.relations) {
          if (!relKeys.has(`${slug(r.target)}:${slug(r.type)}`)) prior.relations.push(r);
        }
      }
    }
    items = [...mergedMap.values()].sort((a, b) => b.importance - a.importance);

    return {
      source: resolvedSource,
      summary: modelSummary || buildPlanSummary(items, resolvedSource),
      items,
    };
  }

  items = items.sort((a, b) => b.importance - a.importance);
  return {
    source: resolvedSource,
    summary: buildPlanSummary(items, resolvedSource),
    items,
  };
}

function buildPlanSummary(items, source) {
  if (!items.length) return `No durable personal facts or entities were found in the ${source} context.`;
  const byKind = {};
  const rooms = new Set();
  let highPriority = 0;
  for (const it of items) {
    byKind[it.kind] = (byKind[it.kind] || 0) + 1;
    if (it.room) rooms.add(it.room);
    if (it.importance >= 0.8) highPriority++;
  }
  const topKinds = Object.entries(byKind)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k, n]) => `${n} ${n === 1 ? k : `${k}s`}`)
    .join(', ');
  return `Organized ${items.length} item${items.length === 1 ? '' : 's'} from ${source} (${topKinds}; ${highPriority} high-importance) across ${rooms.size || 1} room${rooms.size === 1 ? '' : 's'}.`;
}

/* ---------------- Applying the Reasoned Plan to Mind ---------------- */

/**
 * Executes a reasoned Mind import plan inside the caller's Mind write transaction.
 * Creates/matches rooms, files entities by kind and importance, groups desk clusters,
 * links relationships, and supersedes outdated memories.
 */
export function applyMindImportPlan(plan, { autoRelate = true } = {}) {
  const sourceName = tidy(plan?.source || 'External AI') || 'External AI';
  const items = Array.isArray(plan?.items) ? plan.items : [];
  if (!items.length) {
    return {
      status: 'success',
      source: sourceName,
      importedCount: 0,
      entities: [],
      rooms: [],
      desks: [],
      relationships: [],
      superseded: [],
      message: `Nothing new to import from ${sourceName}.`,
    };
  }

  const createdEntities = [];
  const touchedRooms = new Map();
  const createdDesks = [];
  const createdRelations = [];
  const supersededList = [];
  const nameToEntity = new Map();

  // Index existing active entities by slug(name) for relationship linking & superseding
  for (const existing of readMind().entities) {
    if (existing.status === 'active') {
      nameToEntity.set(slug(existing.name), existing);
    }
  }

  // 1. File each reasoned item into Mind with its calibrated kind, importance, confidence, and properties
  for (const rawItem of items) {
    const item = normalizeReasonedMindItem(rawItem, readMind(), sourceName);
    if (!item) continue;

    // Style memories (how the user wants Assistant replies) live as Assistant style memories in Mind
    if (item.isStyleMemory) {
      const src = addMindSource({ kind: 'import', ref: sourceName, excerpt: item.content.slice(0, 240) });
      const entity = upsertMindEntity({
        name: item.name.slice(0, 100),
        type: 'Memory',
        content: item.content,
        memoryType: item.memoryType,
        importance: item.importance,
        confidence: item.confidence,
        properties: { ...item.properties, origin: 'assistant', category: 'style', importedFrom: sourceName },
        sourceIds: [src.id],
      });
      createdEntities.push({
        id: entity.id,
        name: entity.name,
        kind: 'Memory',
        room: 'Assistant Preferences',
        importance: entity.importance,
        confidence: entity.confidence,
        favorite: false,
      });
      nameToEntity.set(slug(entity.name), entity);
      continue;
    }

    const filed = fileInMind({
      name: item.name,
      kind: item.kind,
      room: item.room || undefined,
      favorite: item.favorite,
      content: item.content,
      properties: item.properties,
      memoryType: item.memoryType,
      importance: item.importance,
      confidence: item.confidence,
      source: { kind: 'import', ref: sourceName },
    });

    const entity = filed.entity;
    if (!entity) continue;

    nameToEntity.set(slug(entity.name), entity);
    if (item.replaces) {
      const oldTarget = nameToEntity.get(slug(item.replaces));
      if (oldTarget && oldTarget.id !== entity.id && oldTarget.status === 'active') {
        try {
          supersedeMindEntity(oldTarget.id, entity.id);
          supersededList.push({ oldName: oldTarget.name, newName: entity.name });
        } catch {}
      }
    }

    const roomInfo = touchedRooms.get(filed.room) || { name: filed.room, created: Boolean(filed.createdRoom), items: [] };
    roomInfo.items.push(entity.name);
    touchedRooms.set(filed.room, roomInfo);

    createdEntities.push({
      id: entity.id,
      name: entity.name,
      kind: filed.kind,
      room: filed.room,
      desk: item.desk || null,
      importance: entity.importance,
      confidence: entity.confidence,
      favorite: Boolean(item.favorite),
      properties: entity.properties,
      relations: item.relations,
    });
  }

  // 2. Organize Desk groupings inside manual rooms when items share a desk name (or when 3+ items of a kind cluster in a room)
  const freshGraph = readMind();
  const deskGroups = new Map();
  for (const entry of createdEntities) {
    if (!entry.desk || !entry.room) continue;
    const room = freshGraph.rooms.find(r => r.mode === 'manual' && slug(r.name) === slug(entry.room));
    if (!room) continue;
    const key = `${room.id}:${slug(entry.desk)}`;
    const group = deskGroups.get(key) || { room, deskName: entry.desk, entityIds: [] };
    group.entityIds.push(entry.id);
    deskGroups.set(key, group);
  }

  for (const { room, deskName, entityIds } of deskGroups.values()) {
    if (entityIds.length < 2) continue;
    const currentGraph = readMind();
    const existingDesks = roomEntities(currentGraph, room).filter(e => e.type === 'Desk');
    let desk = existingDesks.find(d => slug(d.name) === slug(deskName));
    if (!desk) {
      desk = upsertMindEntity({ name: deskName, type: 'Desk', memoryType: 'explicit', importance: 0.6 });
      addMindMembership(room.id, desk.id, null);
      createdDesks.push({ id: desk.id, name: desk.name, room: room.name, count: entityIds.length });
    }
    for (const entityId of entityIds) {
      try {
        addMindMembership(room.id, entityId, desk.id);
        relateMindEntities(desk.id, entityId, 'contains');
      } catch {}
    }
  }

  // 3. Link relationships between entities
  for (const entry of createdEntities) {
    for (const rel of entry.relations || []) {
      let target = nameToEntity.get(slug(rel.target));
      if (!target && rel.targetKind) {
        // Create stub entity if explicitly typed in a relation
        try {
          const stub = fileInMind({
            name: rel.target,
            kind: rel.targetKind,
            memoryType: 'learned',
            importance: 0.55,
            confidence: 0.75,
            source: { kind: 'import', ref: sourceName },
          });
          target = stub.entity;
          if (target) nameToEntity.set(slug(target.name), target);
        } catch {}
      }
      if (!target || target.id === entry.id) continue;
      try {
        if (autoRelate && entry.confidence >= 0.8) {
          const edge = relateMindEntities(entry.id, target.id, rel.type || 'related', {
            confidence: entry.confidence,
            importance: entry.importance,
          });
          createdRelations.push({ id: edge.id, from: entry.name, to: target.name, type: edge.type, status: 'active' });
        } else {
          const sug = addMindSuggestion(entry.id, target.id, rel.type || 'related', `Inferred from ${sourceName} import`);
          createdRelations.push({ id: sug.id, from: entry.name, to: target.name, type: sug.type, status: 'suggested' });
        }
      } catch {}
    }
  }

  const roomsSummary = [...touchedRooms.values()];
  const byKind = {};
  for (const e of createdEntities) byKind[e.kind] = (byKind[e.kind] || 0) + 1;

  return {
    status: 'success',
    renderer: 'mind-import',
    type: 'mind-import',
    source: sourceName,
    summary: plan.summary || buildPlanSummary(createdEntities, sourceName),
    importedCount: createdEntities.length,
    byKind,
    entities: createdEntities.map(({ relations: _r, ...rest }) => rest),
    rooms: roomsSummary,
    desks: createdDesks,
    relationships: createdRelations,
    superseded: supersededList,
    openHash: '#mind',
    message: `${plan.summary || buildPlanSummary(createdEntities, sourceName)}${createdDesks.length ? ` Grouped into ${createdDesks.length} desk(s) (${createdDesks.map(d => d.name).join(', ')}).` : ''}${createdRelations.length ? ` Connected ${createdRelations.length} relationship(s).` : ''}${supersededList.length ? ` Updated ${supersededList.length} older record(s).` : ''}`,
  };
}

/**
 * High-level orchestrator: reasons through external chatbot context and commits
 * the organized entities, rooms, desks, and relationships into Mind.
 */
export async function importExternalContextToMind(rawInput, {
  source = 'External AI',
  items = null,
  turn = null,
  turnId = '',
  autoRelate = true,
  dryRun = false,
  signal,
} = {}) {
  const accountKey = mindAccountKey();
  const graph = readMind();

  let plan;
  if (Array.isArray(items) && items.length) {
    const normalized = items.map(it => normalizeReasonedMindItem(it, graph, source)).filter(Boolean);
    plan = {
      source: tidy(source) || 'External AI',
      summary: buildPlanSummary(normalized, tidy(source) || 'External AI'),
      items: normalized,
    };
  } else {
    plan = await reasonExternalContextForMind(rawInput, { source, graph, turn, turnId, signal });
  }

  if (dryRun) {
    return {
      status: 'success',
      dryRun: true,
      source: plan.source,
      summary: plan.summary,
      items: plan.items,
      message: plan.summary,
    };
  }

  return withMindWrite(() => applyMindImportPlan(plan, { autoRelate }), { accountKey });
}
