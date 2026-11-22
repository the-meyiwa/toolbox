import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, deriveName, looksLikeProse, cleanEntry } from '../../js/lib/mind-clean.js';

test('mechanics are fixed without rewording', () => {
  assert.equal(cleanText('my favorite composer is saint saens ,danse macabre specially').text,
    'My favorite composer is saint saens, danse macabre specially.');
  assert.equal(cleanText('i dont like mondays').text, "I don't like mondays.");
  assert.equal(cleanText('the  the lectures').text, 'The lectures.');
  assert.equal(cleanText('what time is it').text, 'What time is it.');
  assert.equal(cleanText('what time is it?').text, 'What time is it?');
});

test('it never invents or drops meaning', () => {
  const input = 'Toolbox earns NOTHING yet';
  assert.equal(cleanText(input).text, 'Toolbox earns NOTHING yet.');
});

test('typographic noise is normalised', () => {
  assert.equal(cleanText('\u201Chi\u201D \u2014 ok').text, '"hi" - ok.');
});

test('prose and names are told apart', () => {
  assert.equal(looksLikeProse('Ade'), false);
  assert.equal(looksLikeProse('group c sen 313 with ade'), true);
  assert.equal(looksLikeProse('Saint-Saens'), false);
});

test('a sentence gets a usable label and keeps the sentence', () => {
  const entry = cleanEntry({ name: 'my favorite composer is saint saens, danse macabre specially' });
  assert.equal(entry.content, 'My favorite composer is saint saens, danse macabre specially.');
  assert.equal(entry.name, 'Saint saens, danse macabre specially');
  assert.equal(entry.confirm, true);
});

test('a bare name saves without a confirmation prompt', () => {
  const entry = cleanEntry({ name: 'Ade' });
  assert.equal(entry.name, 'Ade');
  assert.equal(entry.confirm, false);
});

test('deriveName bounds long sentences', () => {
  const long = 'there are four distinct phases of the academic calendar that everyone forgets about';
  assert.ok(deriveName(long).length <= 75);
});
