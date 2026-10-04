/* ============================================================
   Declarations of the domain knowledge tools. Kept apart from the
   knowledge packs themselves (medicine-kb.js, civil-kb.js,
   computing-kb.js, world-law-kb.js) so the Assistant can offer the
   tools without loading their data until one is called.
   ============================================================ */

export const MEDICAL_DECLARATION = {
  name: 'medical_reference',
  description: 'Medicine and pharmacology reference with working calculators. mode "topic" (clinical frameworks and red flags: history taking, ABCDE, CPR, chest pain, headache, abdominal pain, fever and tropical infections, diabetes, hypertension, pharmacology, pregnancy, children, mental health), "drug" (mechanism, uses, adverse effects, contraindications, monitoring), "interactions" (pass drugs: a list; checks the high-risk pairs), "lab" (adult reference ranges and what high/low suggest), "vitals" (normal ranges by age), "procedure" (indications, contraindications, steps, complications), "calc" (calc: bmi, bsa, crcl, map, corrected_calcium, anion_gap, qtc, paeds_weight, maintenance_fluids, gcs, curb65, cha2ds2vasc, wells_pe, alcohol_units, dose_by_weight; with params). Use it for health questions instead of answering from memory.',
  parameters: { type: 'object', properties: {
    mode: { type: 'string', enum: ['topic', 'drug', 'interactions', 'lab', 'vitals', 'procedure', 'calc'] },
    query: { type: 'string', description: 'The question, drug, lab test, procedure or topic.' },
    drugs: { type: 'array', items: { type: 'string' }, description: 'For interactions: the drugs to check together.' },
    calc: { type: 'string', description: 'Calculator name for mode calc.' },
    params: { type: 'object', description: 'Calculator inputs, e.g. { weight_kg: 70, height_cm: 175 }.' },
  }, required: ['mode'] },
};

export const CIVIL_DECLARATION = {
  name: 'civil_engineering',
  description: 'Civil engineering and construction reference with calculators. mode "topic": soils and site investigation, earthworks, roads and pavements, drainage and flooding, water supply and boreholes, septic tanks, surveying and setting out, retaining walls, bridges, construction management (programmes, BOQ, costs), contracts (FIDIC), site safety, quality testing, Nigerian building approvals. mode "calc" with calc: concrete (volume_m3, mix "1:2:4" → cement bags, sand, gravel), blocks (wall_area_m2, openings_m2), plaster, rebar (diameter_mm, length_m, count), earthworks, runoff (c, intensity_mm_h, area_ha), manning (pipe or channel), slope, bearing_spt, water_demand, septic, paint, tiles, roofing_sheets. Use it for construction quantities and civil questions instead of estimating.',
  parameters: { type: 'object', properties: {
    mode: { type: 'string', enum: ['topic', 'calc'] },
    question: { type: 'string' },
    calc: { type: 'string' },
    params: { type: 'object' },
  }, required: ['mode'] },
};

export const COMPUTING_DECLARATION = {
  name: 'computing_reference',
  description: 'Semiconductors, electronics and computer hardware reference with calculators. mode "topic" (semiconductor physics, diodes and transistors, how chips are made, process nodes, CPU architecture, memory and storage, GPUs and AI accelerators, digital logic and number systems, buses, operating systems, circuits), "material" (band gap, mobility, uses of Si, Ge, GaAs, GaN, SiC, InP…), "interface" (bandwidth of PCIe, USB, Thunderbolt, DDR, HBM, HDMI, DisplayPort, Ethernet, Wi-Fi, SATA, NVMe), "latency" (the latency ladder), "calc" (calc: dynamic_power, ohm, divider, rc, transfer_time, memory_bandwidth, amdahl, base, diode_current, yield; with params).',
  parameters: { type: 'object', properties: {
    mode: { type: 'string', enum: ['topic', 'material', 'interface', 'latency', 'calc'] },
    query: { type: 'string' },
    calc: { type: 'string' },
    params: { type: 'object' },
  }, required: ['mode'] },
};

export const WORLD_LAW_DECLARATION = {
  name: 'world_law',
  description: 'Law in countries around the world. mode "country" (profile: legal family, constitution, highest courts, legislature, data-protection law, official sources) for about 60 countries; "compare" (countries: list, topic); "concept" (legal families, sources of law, contract, criminal law, procedure and arbitration, companies and OHADA, data protection, human rights, family and inheritance, land); "international" (ICJ, ICC, UN Charter, treaties, WTO, regional courts, ECOWAS Court); "sources" (how and where to research a country’s law). For Nigerian practice prefer the dedicated Nigerian legal tools; for current statutes browse_web the official source and cite it.',
  parameters: { type: 'object', properties: {
    mode: { type: 'string', enum: ['country', 'compare', 'concept', 'international', 'sources'] },
    query: { type: 'string', description: 'Country, concept or question.' },
    countries: { type: 'array', items: { type: 'string' } },
    topic: { type: 'string' },
  }, required: ['mode'] },
};

export const DOMAIN_KB_DECLARATIONS = [MEDICAL_DECLARATION, CIVIL_DECLARATION, COMPUTING_DECLARATION, WORLD_LAW_DECLARATION];
