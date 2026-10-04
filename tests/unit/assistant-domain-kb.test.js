/* Assistant domain knowledge packs: medicine, civil engineering, computing, world law. */

import test from 'node:test';
import assert from 'node:assert/strict';

import { medicalReference, medCalc, findDrug, checkInteractions } from '../../js/lib/assistant/medicine-kb.js';
import { civilEngineering, civilCalc } from '../../js/lib/assistant/civil-kb.js';
import { computingReference, compCalc } from '../../js/lib/assistant/computing-kb.js';
import { worldLaw, findCountry } from '../../js/lib/assistant/world-law-kb.js';
import { executeKnowledgeTool, KNOWLEDGE_TOOL_DECLARATIONS } from '../../js/lib/assistant/knowledge-tools.js';
import { selectGroups, TOOL_GROUPS, groupOfTool } from '../../js/lib/assistant/tool-groups.js';

const groupsFor = (text) => selectGroups({ history: [{ role: 'user', content: text }] });

test('every domain tool is declared, grouped and executable', async () => {
  const names = KNOWLEDGE_TOOL_DECLARATIONS.map(d => d.name);
  for (const t of ['medical_reference', 'civil_engineering', 'computing_reference', 'world_law']) {
    assert.ok(names.includes(t), `${t} declared`);
    assert.ok(groupOfTool(t), `${t} belongs to a group`);
  }
  assert.ok(TOOL_GROUPS.building.tools.includes('civil_engineering'));
  assert.equal((await executeKnowledgeTool('medical_reference', { mode: 'vitals' })).status, 'success');
  assert.equal((await executeKnowledgeTool('world_law', { mode: 'country', query: 'Ghana' })).country.name, 'Ghana');
});

test('questions route to the right domain groups', () => {
  assert.ok(groupsFor('I take warfarin and ibuprofen, is that ok?').has('medicine'));
  assert.ok(groupsFor('my arm hurts after the gym').has('medicine'));
  assert.ok(groupsFor('how many blocks for a 3 bedroom bungalow').has('building'));
  assert.ok(groupsFor('design the drainage for my estate road').has('building'));
  assert.ok(groupsFor('explain how a FinFET transistor works').has('computing'));
  assert.ok(groupsFor('what is the legal system of Germany').has('legal'));
  assert.ok(groupsFor('does GDPR apply to a Nigerian startup').has('legal'));
  assert.equal(groupsFor('Sue is coming over at 6').size, 0);
  assert.ok(!groupsFor('my arm is tired').has('computing'));
});

test('drugs: exact, alias and misspelt names', () => {
  assert.equal(findDrug('Augmentin').name, 'Amoxicillin');
  assert.equal(findDrug('amoxicilin').name, 'Amoxicillin');
  assert.equal(findDrug('paracetamole').name, 'Paracetamol');
  assert.equal(findDrug('xyzzyq'), null);
});

test('the well-known dangerous pairs are flagged', () => {
  const r = checkInteractions(['warfarin', 'ibuprofen', 'lisinopril']);
  const pairs = r.interactions.map(i => i.drugs.join('+'));
  assert.ok(pairs.includes('warfarin+ibuprofen'));
  assert.ok(pairs.includes('ibuprofen+lisinopril'));
  assert.equal(checkInteractions('paracetamol and amoxicillin').interactions.length, 0);
});

test('clinical calculators', async () => {
  assert.equal(medCalc('bmi', { weight_kg: 80, height_cm: 180 }).bmi, 24.7);
  assert.equal(medCalc('crcl', { age: 70, weight_kg: 60, creatinine_umol: 120, sex: 'female' }).crcl_ml_min, 36.4);
  assert.equal(medCalc('gcs', { eye: 2, verbal: 2, motor: 4 }).gcs, 8);
  assert.equal(medCalc('qtc', { qt_ms: 400, heart_rate: 60 }).bazett_ms, 400);
  assert.equal(medCalc('paeds_weight', { age_years: 3 }).estimated_kg, 14);
  const bad = await medicalReference({ calc: 'bmi', params: {} });
  assert.equal(bad.status, 'error');
  assert.match(bad.message, /weight_kg/);
});

test('medical topics lead with red flags and carry the safety note', async () => {
  const r = await medicalReference({ query: 'crushing chest pain' });
  assert.equal(r.topics[0].id, 'chest-pain');
  assert.ok(r.topics[0].redFlags.length);
  assert.match(r.safety, /112/);
});

test('construction quantities', async () => {
  const c = civilCalc('concrete', { length_m: 4, width_m: 3, thickness_m: 0.15 });
  assert.equal(c.volume_m3, 1.8);
  assert.ok(c.cement_bags_50kg > 10 && c.cement_bags_50kg < 13);   // about 6.3 bags/m³ for 1:2:4
  assert.equal(civilCalc('rebar', { diameter_mm: 12 }).kg_per_m, 0.889);
  const b = civilCalc('blocks', { wall_area_m2: 100 });
  assert.ok(b.blocks_per_m2 > 9 && b.blocks_per_m2 < 10);
  assert.equal(civilCalc('septic', { users: 10 }).capacity_litres, 3800);
  assert.equal(civilCalc('slope', { rise: 1, run: 50 }).percent, 2);
  const err = await civilEngineering({ calc: 'blocks', params: {} });
  assert.equal(err.status, 'error');
  const t = await civilEngineering({ question: 'laterite fill compaction for my plot' });
  assert.equal(t.topics[0].id, 'soils');
});

test('computing reference and calculators', async () => {
  assert.equal(compCalc('base', { value: '255', from: 10 }).hex, 'FF');
  assert.equal(compCalc('amdahl', { parallel_fraction: 0.9, cores: 8 }).speedup, 4.71);
  assert.equal(compCalc('dynamic_power', { activity: 0.1, capacitance_f: 1e-9, voltage: 1, frequency_hz: 3e9 }).power_w, 0.3);
  const i = await computingReference({ mode: 'interface', query: 'pcie 5' });
  assert.ok(Object.keys(i.interfaces).some(k => /PCIe 5/.test(k)));
  const t = await computingReference({ query: 'how does EUV lithography work' });
  assert.equal(t.topics[0].id, 'fabrication');
  assert.equal((await computingReference({ calc: 'ohm', params: {} })).status, 'error');
});

test('world law: countries, aliases, comparisons and unknowns', async () => {
  assert.equal(findCountry('naija').name, 'Nigeria');
  assert.equal(findCountry('UK').name, 'United Kingdom');
  assert.equal(findCountry('usa').name, 'United States');
  const cmp = await worldLaw({ mode: 'compare', countries: ['Nigeria', 'Germany'] });
  assert.deepEqual(cmp.countries.map(c => c.name), ['Nigeria', 'Germany']);
  const concept = await worldLaw({ mode: 'concept', topic: 'contract' });
  assert.equal(concept.concepts[0].id, 'contract');
  const none = await worldLaw({ mode: 'country', query: 'Atlantis' });
  assert.equal(none.found, false);
  assert.ok(none.known.includes('Nigeria'));
  assert.ok((await worldLaw({ mode: 'international' })).bodies.length > 3);
});
