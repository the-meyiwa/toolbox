import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';

setupDOMEnvironment();
const KEY = 'toolbox_mind_v1';
const reset = () => {
  localStorage.clear();
  localStorage.setItem(KEY + ':memory-migrated', '1');
};

const store = await import('../../js/lib/mind-store.js');
const mindImport = await import('../../js/lib/mind-import.js');
const { executeExtraTool } = await import('../../js/lib/assistant/extra-tools.js');

beforeEach(reset);

test('extractRawChatbotSegments parses ChatGPT memory dumps, Markdown headings, and JSON exports while blocking secrets', () => {
  const dump = [
    '# Work & Projects',
    'Saved memory',
    '- User works as a Senior Software Engineer at Paystack',
    '- User is building an offline-first web app called Toolbox',
    '- API key sk-1234567890abcdef1234567890abcdef should never be imported',
    '# Music & Culture',
    '- My favourite song is Danse Macabre',
    '- Favorite music artist: Burna Boy',
    '- Prefers concise answers in British English without bullet points',
  ].join('\n');

  const extracted = mindImport.extractRawChatbotSegments(dump, 'ChatGPT');
  assert.equal(extracted.source, 'ChatGPT');
  assert.equal(extracted.segments.length, 5);
  assert.ok(!extracted.segments.some(s => /sk-1234567890/i.test(s.text)));
  assert.equal(extracted.segments[0].category, 'Work & Projects');
  assert.equal(extracted.segments[2].category, 'Music & Culture');
});

test('local reasoner classifies raw chatbot segments by specific Kind, Room, Importance, Favorites, and Relations', async () => {
  const raw = [
    '# Work',
    '- User works as a Principal Architect at Flutterwave',
    '- User is building a personal knowledge graph called Mind Palace',
    '# Favorites',
    '- My favourite song is Clair de Lune',
    '- Favorite book: The Pragmatic Programmer',
    '- User is allergic to penicillin',
    '# Preferences',
    '- Prefers concise responses in British English',
  ].join('\n');

  const res = await mindImport.importExternalContextToMind(raw, { source: 'Claude' });
  assert.equal(res.status, 'success');
  assert.equal(res.source, 'Claude');
  assert.ok(res.importedCount >= 6);

  const graph = store.readMind();
  const active = graph.entities.filter(e => e.status === 'active');

  // 1. Song filed in Music + Favorites smart room with high importance
  const song = active.find(e => e.name === 'Clair de Lune');
  assert.ok(song);
  assert.equal(song.type, 'Song');
  assert.equal(song.properties.favorite, true);
  assert.ok(song.importance >= 0.8);

  // 2. Book filed as Book
  const book = active.find(e => e.name === 'The Pragmatic Programmer');
  assert.ok(book);
  assert.equal(book.type, 'Book');
  assert.equal(book.properties.favorite, true);

  // 3. Project filed as Project in Work room
  const proj = active.find(e => e.name === 'Mind Palace');
  assert.ok(proj);
  assert.equal(proj.type, 'Project');
  assert.ok(proj.importance >= 0.8);

  // 4. Allergy filed with high importance
  const allergy = active.find(e => /penicillin/i.test(e.name));
  assert.ok(allergy);
  assert.ok(allergy.importance >= 0.9);

  // 5. Style preference stored as Assistant style memory
  const styleMem = active.find(e => e.type === 'Memory' && e.properties?.category === 'style');
  assert.ok(styleMem);
  assert.match(styleMem.content, /British English/);
});

test('model-assisted reasoning organizes items into rooms, desks, relationships, and supersedes outdated facts', async () => {
  // Seed an older city in Mind
  const placesRoom = store.addMindRoom('Places');
  const oldCity = store.upsertMindEntity({ name: 'Ibadan', type: 'City', content: 'Lives in Ibadan.' });
  store.addMindMembership(placesRoom.id, oldCity.id);

  // Mock model gateway turn returning reasoned items with desks, properties, relationships, and replaces
  const mockTurn = async () => ({
    text: JSON.stringify({
      summary: 'Reasoned through ChatGPT export: 3 active engineering items on the Tech Stack desk, updated residence to Lagos, and linked project dependencies.',
      items: [
        {
          name: 'Lagos',
          kind: 'City',
          room: 'Places',
          importance: 0.9,
          confidence: 0.95,
          memoryType: 'explicit',
          content: 'Moved to Lagos in 2026.',
          properties: { country: 'Nigeria' },
          replaces: 'Ibadan',
        },
        {
          name: 'Toolbox',
          kind: 'Project',
          room: 'Work',
          desk: 'Core Systems',
          importance: 0.92,
          confidence: 0.95,
          memoryType: 'explicit',
          content: 'Modular workspace and personal knowledge platform.',
          properties: { status: 'active' },
          relations: [{ target: 'TypeScript', type: 'uses' }],
        },
        {
          name: 'KoreLearn',
          kind: 'Project',
          room: 'Work',
          desk: 'Core Systems',
          importance: 0.88,
          confidence: 0.92,
          memoryType: 'explicit',
          content: 'Adaptive learning platform.',
          properties: { status: 'active' },
        },
        {
          name: 'TypeScript',
          kind: 'Programming language',
          room: 'Technology',
          importance: 0.8,
          confidence: 0.9,
          memoryType: 'explicit',
          content: 'Primary language for frontend and server modules.',
        },
      ],
    }),
  });

  const res = await mindImport.importExternalContextToMind('User moved from Ibadan to Lagos and builds Toolbox and KoreLearn using TypeScript.', {
    source: 'ChatGPT',
    turn: mockTurn,
  });

  assert.equal(res.status, 'success');
  assert.equal(res.importedCount, 4);
  assert.equal(res.desks.length, 1);
  assert.equal(res.desks[0].name, 'Core Systems');
  assert.equal(res.desks[0].room, 'Work');
  assert.equal(res.superseded.length, 1);
  assert.equal(res.superseded[0].oldName, 'Ibadan');
  assert.equal(res.superseded[0].newName, 'Lagos');

  const graph = store.readMind();
  // Old entity is marked superseded
  const ibadan = graph.entities.find(e => e.id === oldCity.id);
  assert.equal(ibadan.status, 'superseded');

  // Toolbox -> uses -> TypeScript relationship is active
  const toolbox = graph.entities.find(e => e.name === 'Toolbox' && e.status === 'active');
  const ts = graph.entities.find(e => e.name === 'TypeScript' && e.status === 'active');
  assert.ok(toolbox && ts);
  assert.ok(graph.relationships.some(r => r.status === 'active' && r.from === toolbox.id && r.to === ts.id && r.type === 'uses'));
});

test('Assistant mind tool action "import_context" and "export_prompt" work end-to-end', async () => {
  const promptRes = await executeExtraTool('mind', { action: 'export_prompt', sourceRef: 'ChatGPT' });
  assert.equal(promptRes.status, 'success');
  assert.match(promptRes.prompt, /Toolbox Mind/);

  const importRes = await executeExtraTool('mind', {
    action: 'import_context',
    sourceRef: 'Gemini',
    items: [
      {
        name: 'Danse Macabre',
        kind: 'Song',
        favorite: true,
        importance: 0.9,
        confidence: 0.95,
        memoryType: 'explicit',
        content: 'All-time favourite orchestral piece by Saint-Saëns.',
        properties: { composer: 'Camille Saint-Saëns' },
      },
      {
        name: 'Camille Saint-Saëns',
        kind: 'Composer',
        importance: 0.78,
        confidence: 0.9,
        memoryType: 'explicit',
        content: 'French Romantic composer.',
        relations: [{ target: 'Danse Macabre', type: 'related' }],
      },
    ],
  });

  assert.equal(importRes.status, 'success');
  assert.equal(importRes.importedCount, 2);
  assert.equal(importRes.source, 'Gemini');
  const graph = store.readMind();
  assert.ok(graph.entities.some(e => e.name === 'Danse Macabre' && e.type === 'Song'));
  assert.ok(graph.entities.some(e => e.name === 'Camille Saint-Saëns' && e.type === 'Composer'));
});
