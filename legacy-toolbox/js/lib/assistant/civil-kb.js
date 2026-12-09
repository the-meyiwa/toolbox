/* ============================================================
   Civil engineering and construction for the Assistant.

   Complements architecture-kb.js (buildings, structures, loads,
   concrete, steel, foundations): this pack covers the ground, water,
   roads and the business of building:

   - topic: geotechnics, earthworks, roads and pavements, drainage and
     hydrology, water supply, sanitation, surveying and setting out,
     bridges, retaining walls, construction management (programmes,
     BOQ, contracts), site safety, quality testing, and how building
     approval works in Nigeria;
   - calc: concrete materials by mix ratio, blocks and mortar, plaster,
     rebar weight, earthworks volumes, rational-method runoff, Manning
     pipe/channel flow, slope, allowable bearing from SPT, water demand,
     septic tank, paint, tiles, roofing sheets.
   Everything is preliminary: the notes say when an engineer, a soil
   test or the local code must decide.
   ============================================================ */

const T = (id, title, match, points, pitfalls = []) => ({ id, title, match, points, pitfalls });

export const CIVIL_TOPICS = [
  T('soils', 'Soils and site investigation', /\bsoil|clay|sand|laterite|silt|geotech|site investigation|bearing|spt|borehole|expansive|black cotton/i, [
    'Investigate before you design: trial pits for small buildings, boreholes with SPT (Standard Penetration Test) for anything heavier; test for bearing capacity, groundwater level and sulfates.',
    'Presumed allowable bearing (preliminary only): soft clay 25–75 kPa; firm clay 75–150; stiff clay 150–300; loose sand < 100; medium-dense sand 100–300; dense sand and gravel 300–600; laterite (well-drained) often 150–300; weathered rock 600+.',
    'Expansive ("black cotton") clays swell and shrink with moisture and crack light buildings: go deeper (piles or under-reamed piers), keep water away with aprons and drains, avoid trees near walls.',
    'Laterite is common across Nigeria and makes good fill and sub-base when compacted; peat and organic soils are unsuitable for foundations.',
    'Compaction: place fill in 150–250 mm layers at near optimum moisture content and compact to about 95% of Proctor maximum dry density; test in place (sand replacement or nuclear gauge).',
  ], ['Building on uncompacted fill', 'Ignoring a high water table', 'Assuming one test pit represents the whole site']),
  T('earthworks', 'Earthworks and excavation', /\bexcavat|earthwork|cut and fill|trench|backfill|shoring|dewater|grading/i, [
    'Bulking and shrinkage: excavated soil swells 10–30% (more for rock, 40–60%) and compacted fill shrinks; plan haulage on loose volume and fill on compacted volume.',
    'Trenches deeper than about 1.2–1.5 m need support (shoring, trench boxes) or battered sides; keep spoil and plant back from the edge.',
    'Dewater with sumps and pumps or wellpoints where the water table is high; lower it before excavating, not during.',
  ], ['Unsupported deep trenches (the most common fatal site accident after falls)', 'Stockpiling spoil at the trench edge']),
  T('roads', 'Roads and pavements', /\broad|pavement|asphalt|bitumen|tarmac|sub-?base|cbr|camber|highway|interlock|paving|kerb|culvert/i, [
    'Flexible pavement layers (top down): asphalt wearing course 40–50 mm, binder course 50–60 mm, crushed-stone base 150–200 mm, sub-base 150–300 mm, compacted subgrade. Thicknesses come from traffic (ESALs) and subgrade CBR.',
    'Subgrade CBR (California Bearing Ratio): under 3% is poor (improve it or thicken the pavement); 5–8% typical; above 15% is good. Lime or cement stabilisation improves weak soils.',
    'Drainage makes or breaks a road: camber 2.5–3% for asphalt, side drains, and culverts at low points. Water in the base is what causes potholes.',
    'Interlocking concrete pavers (common in Nigerian estates): 60 mm for pedestrians, 80 mm for vehicles, on 30–50 mm bedding sand over a compacted base, with edge restraints.',
    'Geometric basics: lane width 3.0–3.65 m, footpaths at least 1.5 m (1.8 m to pass a wheelchair), gradients up to about 8–10% on local roads.',
  ], ['No side drains', 'Paving over uncompacted or wet subgrade', 'No edge restraint for pavers']),
  T('drainage', 'Drainage, flooding and hydrology', /\bdrain|flood|storm ?water|rainfall|runoff|gutter|culvert|channel|hydrolog|manning|soakaway/i, [
    'Peak runoff (rational method, small catchments under about 80 ha): Q = C i A / 360, with Q in m³/s, i in mm/h for a storm as long as the time of concentration, A in hectares. C: roofs and asphalt 0.8–0.95, gravel 0.4–0.6, lawns 0.1–0.35, forest 0.1–0.2.',
    'Pipe and channel capacity: Manning’s equation V = (1/n) R^(2/3) S^(1/2); n is 0.013 for concrete pipes, 0.015 for rough concrete, 0.025–0.035 for earth channels.',
    'Self-cleansing velocity is about 0.6–0.75 m/s (stormwater 0.75–1.0); keep below about 3 m/s in concrete to limit scour.',
    'Lagos and coastal cities flood because drains are blocked and outfalls are tidal: build at least 300–600 mm above the highest known flood level and keep open drains clear.',
    'Soakaways need permeable soil and a water table well below them; test infiltration before relying on one.',
  ], ['Designing for average, not storm, rainfall', 'Blocking natural waterways with buildings or fill']),
  T('water-supply', 'Water supply and boreholes', /\bwater supply|borehole|well|pump|tank|reservoir|plumbing|water demand|pressure/i, [
    'Domestic demand: about 100–150 L per person per day in urban homes (WHO basic access is 20 L); size storage for 1–2 days of use.',
    'Boreholes: depth depends on the aquifer (often 40–150 m in Lagos sands, deeper in basement rock); test the water (bacteria, iron, nitrate, salinity) before drinking.',
    'Overhead tanks need about 10 m of head for comfortable pressure at taps (1 bar); pumps size from flow rate and total head including friction.',
    'Keep wells and boreholes at least 15–30 m from septic tanks and soakaways, uphill where possible.',
  ]),
  T('sanitation', 'Sanitation and septic tanks', /\bseptic|sewage|soak ?away|sewer|toilet|wastewater|manhole|inspection chamber/i, [
    'Septic tank capacity (common rule): about 2,000 litres plus 180 litres per user (more for heavy water use); two compartments, the first about two thirds of the length.',
    'Desludge every 1–3 years; the outflow goes to a soakaway or drainage field sized from a percolation test.',
    'Drain pipes: 100 mm for soil pipes at falls of about 1:40 to 1:80; inspection chambers at every change of direction and at junctions.',
  ], ['Soakaway near a well', 'No vent pipe on the drainage system']),
  T('surveying', 'Surveying and setting out', /\bsurvey|setting out|level(l)?ing|theodolite|total station|gps|datum|benchmark|coordinates|plot|beacon/i, [
    'Establish a benchmark and work from it; check every level with a closed loop (misclosure within a few mm per km).',
    'Setting out: profile boards past the excavation, check diagonals for square (3-4-5 rule), and check again before concreting.',
    'In Nigeria, a registered surveyor (SURCON) prepares the survey plan; check beacons on site against the plan and the Surveyor-General’s charting before buying land.',
  ], ['Buying land without charting the survey plan', 'Setting out from a fence, not from beacons']),
  T('retaining', 'Retaining walls and slopes', /\bretaining|slope|embankment|gabion|landslide|erosion|sheet pile/i, [
    'Types: gravity (mass concrete, gabions) to about 3 m; cantilever reinforced concrete 3–6 m; anchored or sheet-piled beyond that.',
    'Retaining walls fail from water pressure more than soil: always provide drainage (weep holes, granular backfill, a filter drain).',
    'Safe cut slopes in soil are often 1:1.5 to 1:2 (vertical:horizontal); erosion control with vegetation, terracing or gabions.',
  ], ['No drainage behind the wall', 'Building at the toe or crest of an unstable slope']),
  T('bridges', 'Bridges and culverts', /\bbridge|culvert|abutment|pier|span|deck/i, [
    'Culverts (pipe or box) for small streams; slab bridges to about 15 m; beam and girder bridges 15–60 m; arches, cable-stayed and suspension beyond.',
    'Bridges are designed for vehicle loading models (e.g. Eurocode LM1, AASHTO HL-93) plus scour at piers in floods; scour is the leading cause of bridge collapse.',
  ]),
  T('management', 'Construction management, costs and programmes', /\bprogramme|schedule|gantt|critical path|cpm|boq|bill of quantities|cost estimate|budget|quantity survey|tender|procure|project manag/i, [
    'Sequence for a typical building: site clearance, setting out, excavation, foundations, DPC, blockwork, columns and lintels, slabs, roof, plastering, services first fix, screeds, ceilings, second fix, finishes, external works.',
    'Critical path method: list activities, durations and dependencies; the longest path sets the finish date; activities off it have float.',
    'A bill of quantities measures each item (m³ concrete, m² blockwork, kg rebar, nr doors) under a standard method (NRM2, SMM7, CESMM); rates include materials, labour, plant, overheads and profit.',
    'Budget a contingency (5–10%, more for renovation) and track cost against value earned (earned value: CPI and SPI).',
  ], ['Starting without drawings and a BOQ', 'No contingency', 'Paying ahead of work done']),
  T('contracts', 'Construction contracts and procurement', /\bcontract|fidic|jct|nec\b|variation|retention|liquidated damages|claims|arbitration|tender/i, [
    'Standard forms: FIDIC (international; Red Book for employer-designed, Yellow for design-build, Silver for EPC turnkey), JCT and NEC (UK).',
    'Key clauses: scope and drawings, contract sum and payment schedule, variations, extensions of time, liquidated damages for delay, retention (often 5%, half released at completion), defects liability period (6–12 months), insurance, dispute resolution.',
    'Measure and certify work before paying; document every instruction in writing.',
  ]),
  T('safety', 'Site safety (HSE)', /\bsafety|hse|ppe|scaffold|working at height|accident|hazard|risk assessment|collapse/i, [
    'Leading causes of site deaths: falls from height, being struck by moving vehicles or objects, collapses (trenches, structures), and electrocution.',
    'Controls: edge protection and scaffolds inspected weekly, harnesses where edges cannot be protected, banksmen for reversing plant, shoring in trenches, PPE (hard hat, boots, hi-vis, gloves, eye protection).',
    'Building collapses in Nigeria are most often traced to poor materials (weak concrete, undersized rebar), unapproved extra floors and no supervision: insist on tests and registered professionals.',
  ]),
  T('quality', 'Quality control and testing', /\bslump|cube test|quality|testing|compressive strength|rebar test|tensile|inspection|ncr/i, [
    'Concrete: slump test on site (about 25–100 mm for normal work, higher with superplasticiser); cubes (150 mm) crushed at 7 and 28 days; 7-day strength is roughly 65–70% of 28-day.',
    'Reinforcement: check diameters and mass per metre (d²/162 kg/m) against the specification; many site failures trace to undersized bars.',
    'Sandcrete blocks: the Nigerian standard (NIS 87) sets minimum strengths of about 2.5–3.45 N/mm²; many market blocks fall far short. Test samples before buying in bulk.',
  ]),
  T('nigeria-approvals', 'Building approvals in Nigeria', /\bapproval|permit|lasbca|lasppa|laspppa|lasg|planning permission|building permit|coren|arcon|niob|niqs|c of o|certificate of occupancy|governor.s consent/i, [
    'Title first: Certificate of Occupancy (C of O) or Governor’s Consent on a registered survey; verify at the state lands registry.',
    'In Lagos, planning permits come from the Lagos State Physical Planning Permit Authority (LASPPPA) and construction stages are certified by the Lagos State Building Control Agency (LASBCA); other states have equivalents.',
    'Professionals must be registered: architects (ARCON), engineers (COREN), quantity surveyors (QSRBN), builders (CORBON), town planners (TOPREC).',
    'Drawings needed: architectural, structural (with calculations), mechanical and electrical; plus soil test, survey plan and, for larger projects, an environmental impact assessment.',
  ]),
];

/* ---------------- calculators ---------------- */

const r = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const BAG = 50;               // kg cement bag
const CEMENT_DENSITY = 1440;  // kg/m³ loose

export function civilCalc(name, p = {}) {
  const n = (k, d) => (p[k] === undefined || p[k] === '' ? d : Number(p[k]));
  switch (String(name).toLowerCase()) {
    case 'concrete': {
      // Dry volume factor 1.54 for voids and waste in nominal mixes.
      const dims = n('length_m') * n('width_m') * (n('thickness_m') || n('depth_m') || n('height_m'));
      const vol = n('volume_m3') || (dims > 0 ? dims : NaN); const [c, s, g] = String(p.mix || '1:2:4').split(':').map(Number);
      if (!(vol > 0 && c > 0 && s >= 0 && g >= 0)) throw new Error('Give volume_m3 (or length_m, width_m and thickness_m) and mix like "1:2:4".');
      const dry = vol * 1.54, parts = c + s + g;
      const cement = dry * c / parts * CEMENT_DENSITY;
      return { volume_m3: r(vol, 3), cement_kg: Math.round(cement), cement_bags_50kg: r(cement / BAG, 1), sand_m3: r(dry * s / parts), gravel_m3: r(dry * g / parts), water_litres_approx: Math.round(cement * 0.5), method: 'Dry volume = wet × 1.54; cement density 1440 kg/m³; w/c about 0.5', note: '1:2:4 is roughly C15–C20; structural work should use a designed mix by weight. Add 5% for waste.' };
    }
    case 'blocks': {
      const area = n('wall_area_m2'), openings = n('openings_m2', 0), w = n('block_length_mm', 450), h = n('block_height_mm', 225), joint = n('joint_mm', 10);
      if (!(area > 0)) throw new Error('Give wall_area_m2 (and openings_m2).');
      const net = Math.max(0, area - openings), per = 1 / (((w + joint) / 1000) * ((h + joint) / 1000));
      const blocks = Math.ceil(net * per * 1.05);
      const thick = n('block_thickness_mm', 225);
      // Mortar from the joint geometry (bed and perpendicular joints), plus a quarter for hollow cores and waste.
      const rows = 1000 / (h + joint);
      const wet = net * (rows * (thick / 1000) * (joint / 1000) + per * (h / 1000) * (thick / 1000) * (joint / 1000)) * 1.25;
      const cementGeom = wet * 1.33 / 7 * CEMENT_DENSITY;     // 1:6 mix
      return {
        net_area_m2: r(net), blocks_per_m2: r(per, 1), blocks_with_5pct_waste: blocks,
        mortar_m3: r(wet, 3), cement_bags_by_geometry_1_6: r(cementGeom / BAG, 1), sand_m3: r(wet * 1.33 * 6 / 7, 2),
        cement_bags_site_rule: r(blocks / 35, 1),
        note: '450 × 225 mm blocks give about 9–10 per m² with joints. Site practice in Nigeria often reckons one 50 kg bag per 30–40 nine-inch blocks (thicker joints); the geometric figure assumes 10 mm joints.',
      };
    }
    case 'plaster': {
      const area = n('area_m2'), t = n('thickness_mm', 15); const [c, s] = String(p.mix || '1:4').split(':').map(Number);
      if (!(area > 0)) throw new Error('Give area_m2 (and thickness_mm, mix).');
      const wet = area * t / 1000, dry = wet * 1.33 * 1.2;   // voids and uneven walls
      const cement = dry * c / (c + s) * CEMENT_DENSITY;
      return { wet_volume_m3: r(wet, 3), cement_bags_50kg: r(cement / BAG, 1), sand_m3: r(dry * s / (c + s)), note: 'Internal plaster 12–15 mm (1:4 to 1:6), external 15–20 mm (1:4); both sides of a wall double the area.' };
    }
    case 'rebar': {
      const d = n('diameter_mm'), len = n('length_m', 12), count = n('count', 1);
      if (!(d > 0)) throw new Error('Give diameter_mm (and length_m, count).');
      const kgm = d * d / 162;
      return { kg_per_m: r(kgm, 3), total_kg: r(kgm * len * count, 1), tonnes: r(kgm * len * count / 1000, 3), bars_per_tonne_12m: Math.floor(1000 / (kgm * 12)), formula: 'mass per metre = d² / 162 kg', note: 'Standard bars are 12 m long; check the mass of delivered bars against this (undersized "Y12" is a common fraud).' };
    }
    case 'earthworks': {
      const a1 = n('area1_m2'), a2 = n('area2_m2'), am = n('area_mid_m2'), L = n('length_m'), swell = n('swell_percent', 25);
      if (!(a1 >= 0 && a2 >= 0 && L > 0)) throw new Error('Give area1_m2, area2_m2, length_m (area_mid_m2 for the prismoidal formula).');
      const v = am > 0 ? L / 6 * (a1 + 4 * am + a2) : L * (a1 + a2) / 2;
      return { bank_volume_m3: r(v, 1), loose_volume_m3: r(v * (1 + swell / 100), 1), truckloads_15m3: Math.ceil(v * (1 + swell / 100) / 15), method: am > 0 ? 'prismoidal' : 'average end area' };
    }
    case 'runoff': case 'rational': {
      const C = n('c'), i = n('intensity_mm_h'), A = n('area_ha');
      if (!(C > 0 && i > 0 && A > 0)) throw new Error('Give c (0–1), intensity_mm_h and area_ha.');
      const Q = C * i * A / 360;
      return { peak_flow_m3_s: r(Q, 3), peak_flow_l_s: r(Q * 1000, 0), formula: 'Q = C i A / 360', note: 'Use the intensity for a storm lasting the time of concentration, from local IDF curves.' };
    }
    case 'manning': {
      const nn = n('n', 0.013), S = n('slope'), shape = String(p.shape || 'pipe');
      if (!(S > 0)) throw new Error('Give slope (e.g. 0.01 for 1%) and pipe diameter_m or channel width_m and depth_m.');
      let A, P;
      if (shape === 'pipe') { const D = n('diameter_m'); if (!(D > 0)) throw new Error('Give diameter_m.'); A = Math.PI * D * D / 4; P = Math.PI * D; }
      else { const b = n('width_m'), y = n('depth_m'), z = n('side_slope', 0); if (!(b > 0 && y > 0)) throw new Error('Give width_m and depth_m.'); A = (b + z * y) * y; P = b + 2 * y * Math.sqrt(1 + z * z); }
      const R = A / P, V = (1 / nn) * R ** (2 / 3) * Math.sqrt(S);
      return { velocity_m_s: r(V), capacity_m3_s: r(V * A, 3), hydraulic_radius_m: r(R, 3), note: V < 0.6 ? 'Below about 0.6 m/s silt settles: steepen or narrow.' : V > 3 ? 'Above about 3 m/s scour is likely in concrete: add drops or lining.' : 'Velocity is in the self-cleansing range.', flowing: shape === 'pipe' ? 'full' : 'open channel' };
    }
    case 'slope': {
      const rise = n('rise'), run = n('run');
      if (!(run > 0)) throw new Error('Give rise and run (same units).');
      return { percent: r(rise / run * 100, 2), ratio: `1:${r(run / rise, 1)}`, degrees: r(Math.atan(rise / run) * 180 / Math.PI, 2) };
    }
    case 'bearing_spt': {
      // Terzaghi–Peck style rule of thumb for footings on sand: qa ≈ 12 N kPa for 25 mm settlement, B ≤ 1.2 m.
      const N = n('spt_n'); if (!(N > 0)) throw new Error('Give spt_n (corrected blow count).');
      return { allowable_kPa_approx: Math.round(12 * N), note: 'Rule of thumb for small footings on sand (about 25 mm settlement). Clays need undrained shear strength: qa ≈ 2 × cu roughly. A geotechnical engineer sets the design value.' };
    }
    case 'water_demand': {
      const people = n('people'), lpcd = n('litres_per_person_day', 120), days = n('storage_days', 1.5);
      if (!(people > 0)) throw new Error('Give people (and litres_per_person_day, storage_days).');
      const daily = people * lpcd;
      return { daily_litres: daily, storage_litres: Math.round(daily * days), note: 'Common tank sizes: 1,000, 2,000, 3,000, 5,000 and 10,000 litres.' };
    }
    case 'septic': {
      const users = n('users'); if (!(users > 0)) throw new Error('Give users.');
      const v = 2000 + 180 * users;
      return { capacity_litres: v, capacity_m3: r(v / 1000, 2), layout: 'Two compartments, the first about 2/3 of the length; liquid depth 1.2–1.5 m', note: 'Rule of thumb (BS 6297 style). Desludge every 1–3 years.' };
    }
    case 'paint': {
      const area = n('area_m2'), coats = n('coats', 2), coverage = n('coverage_m2_per_l', 10);
      if (!(area > 0)) throw new Error('Give area_m2 (and coats, coverage_m2_per_l).');
      const l = area * coats / coverage;
      return { litres: r(l, 1), buckets_20l: Math.ceil(l / 20), buckets_4l: Math.ceil(l / 4), note: 'Emulsion covers about 8–12 m² per litre per coat; rough or new plaster takes more (prime it).' };
    }
    case 'tiles': {
      const area = n('area_m2'), size = String(p.tile || '600x600').split(/x|×/).map(Number), waste = n('waste_percent', 10);
      if (!(area > 0 && size[0] > 0 && size[1] > 0)) throw new Error('Give area_m2 and tile like "600x600" (mm).');
      const per = 1 / (size[0] / 1000 * size[1] / 1000);
      return { tiles: Math.ceil(area * per * (1 + waste / 100)), per_m2: r(per, 2), adhesive_bags_20kg: Math.ceil(area / 4), grout_kg: r(area * 0.3, 1), note: 'Add more waste (12–15%) for diagonal layouts.' };
    }
    case 'roofing_sheets': {
      const length = n('roof_length_m'), slope = n('rafter_length_m'), sheetW = n('effective_width_m', 0.8), sheetL = n('sheet_length_m', 0), sides = n('slopes', 2);
      if (!(length > 0 && slope > 0)) throw new Error('Give roof_length_m and rafter_length_m (eaves to ridge), and slopes.');
      const across = Math.ceil(length / sheetW);
      const runs = sheetL > 0 ? Math.ceil(slope / (sheetL - 0.15)) : 1;
      return { sheets: across * runs * sides, area_m2: r(length * slope * sides, 1), note: sheetL ? 'Includes 150 mm end laps.' : 'Assumes one sheet per run cut to length (long-span aluminium).' };
    }
    default: throw new Error('Unknown calculator. Use concrete, blocks, plaster, rebar, earthworks, runoff, manning, slope, bearing_spt, water_demand, septic, paint, tiles, roofing_sheets.');
  }
}

/** Entry point for the civil_engineering tool. */
export async function civilEngineering({ mode = 'topic', question = '', calc = '', params = {} } = {}) {
  if (mode === 'calc' || calc) {
    try { return { status: 'success', mode: 'calc', calculator: calc || question, result: civilCalc(calc || question, params || {}), note: 'Preliminary figures; confirm with an engineer, a soil test and the local code before building.' }; }
    catch (e) { return { status: 'error', mode: 'calc', message: e.message }; }
  }
  const topics = CIVIL_TOPICS.filter(t => t.match.test(question));
  let learned = [];
  try { learned = (await import('./knowledge-library.js')).searchKnowledge(question, { limit: 4 }); } catch { /* no storage */ }
  return {
    status: 'success', mode: 'topic',
    topics: (topics.length ? topics : CIVIL_TOPICS.slice(0, 2)).slice(0, 4).map(({ id, title, points, pitfalls }) => ({ id, title, points, pitfalls: pitfalls.length ? pitfalls : undefined })),
    ...(learned.length ? { learned: learned.map(c => ({ term: c.term, summary: c.summary, source: c.source })) } : {}),
    message: 'Apply these to the person’s project; show any calculation with civil_engineering calc. For structural members use architecture_advisor; say where an engineer, soil test or local code must decide.',
  };
}
