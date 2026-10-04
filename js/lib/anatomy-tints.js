/* Tissue colours for the Anatomy Explorer.
   Each body system ships as one colour, so a tendon looked like the muscle it pulls and a vein like
   its artery. These tints give each structure the colour of its tissue (read from its name), and a
   slight per-structure shade so neighbouring structures can be told apart. */

// [pattern, sRGB hex], first match wins. Patterns are matched against the lower-case name.
const RULES = {
  skeletal: [
    [/cartilage|meniscus|intervertebral disc|symphysis/, 0xd9e2e4],
    [/ligament|tendon|aponeurosis|membrane|capsule/, 0xe6dcc6],
    [/tooth|teeth/, 0xf3eedc],
    [/./, 0xe3d8c2],                                    // bone: ivory, not paper white
  ],
  muscular: [
    [/aponeurosis|tendon|fascia|retinaculum|membrane|ligament/, 0xe4d8bf],
    [/diaphragm/, 0x9c3d34],
  ],
  nervous: [
    [/ventricle|aqueduct|central canal|foramen|fossa/, 0x86a9c8],
    [/optic nerve|optic tract|optic chiasm|nerve/, 0xeedfbd],
    [/corpus callosum|capsule|commissure|fornix|stria|brachium|lamina terminalis|peduncle|tract/, 0xebe2d4],
    [/thalamus|putamen|pallidus|caudate|amygdala|hippocampus|nucleus|geniculate|colliculus|habenula|mammillary/, 0xc99e92],
    [/pituitary|pineal/, 0xc68a78],
    [/choroid plexus/, 0xb0544a],
    [/cerebellum/, 0xcf9f92],
    [/spinal cord|medulla|pons|midbrain/, 0xe2cbb5],
    [/gyrus|gyri|insula|lobe|cortex/, 0xd7aea3],
  ],
  cardiovascular: [
    [/valve/, 0xe7d6c0],
    [/vein|vena|sinus/, 0x40598f],
    [/pulmonary artery|pulmonary trunk/, 0x5b6aa3],   // carries blood without oxygen: drawn blue by convention
    [/pulmonary vein/, 0xb23a35],
    [/artery|aorta|arterial|trunk|branch/, 0xb7322d],
    [/heart|ventricle|atrium|myocard/, 0x9a3a33],
  ],
  respiratory: [
    [/trachea|bronch/, 0xdcc9b6],
    [/lung|lobe/, 0xd69c98],
  ],
  digestive: [
    [/tooth|teeth/, 0xf3eedc],
    [/gingiva/, 0xcf7b78],
    [/liver/, 0x7e2f26],
    [/spleen/, 0x6e2c3b],
    [/gallbladder/, 0x5f7a3c],
    [/pancrea/, 0xd8b07c],
    [/taenia/, 0xe0cdb0],
    [/stomach|esophagus|duodenum|jejunum|ileum|colon|rectum|appendix/, 0xd59b8b],
  ],
  urinary: [
    [/adrenal/, 0xd8a34f],
    [/kidney/, 0x8e3b31],
    [/ureter|urethra/, 0xdcb9a0],
    [/bladder/, 0xd7a08c],
  ],
  endocrine: [
    [/thymus/, 0xd9b7a0],
    [/testis|epididymis/, 0xd7c2ae],
    [/prostate|seminal/, 0xc9a08a],
    [/deferent/, 0xe2d0b6],
    [/penis|glans|cavernosum|spongiosum/, 0xc78578],
    [/pineal/, 0xc68a78],
  ],
};

/** The sRGB hex for a structure's tissue, or null to keep its system's colour. */
export function tintFor(structure) {
  const name = String(structure?.name || '').toLowerCase();
  for (const [re, hex] of RULES[structure?.system] || []) if (re.test(name)) return hex;
  return null;
}

/** A stable shade factor (about 0.92–1.06) so neighbouring structures read as separate pieces. */
export function shadeFor(structure) {
  const s = String(structure?.id || structure?.name || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 0.92 + ((h >>> 0) % 1000) / 1000 * 0.14;
}
