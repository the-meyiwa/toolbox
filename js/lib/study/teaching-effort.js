/* ============================================================
   Study — how much model a topic deserves

   Not every lesson needs the same brain. "Boil an egg" is one jump
   from a five year old's experience; "why a neural network needs a
   loss function" is six jumps and every one of them can be stated
   wrong. The gateway charges the same either way, so the only honest
   signal available is the topic itself: how abstract it is, how far
   it sits from everyday experience, how broad it is, and whether the
   learner already has something to hang it on.

   Pure and deterministic, so it can be tested and tuned, and so the
   tier can be explained to the learner when they ask why a lesson
   felt slow or shallow.
   ============================================================ */

// Words that name something you cannot point at. Each one is a layer
// of explanation that has to be built before the topic makes sense.
const ABSTRACT = [
  'abstract', 'algorithm', 'axiom', 'bayesian', 'boltzmann', 'calculus', 'causality',
  'chromatography', 'cipher', 'compiler', 'concurrency', 'consensus', 'covariance',
  'cryptography', 'derivative', 'determinant', 'dialectic', 'diffusion', 'eigen',
  'electromagnetism', 'eigenvalue', 'entanglement', 'entropy', 'epistemology', 'equivalent', 'ether',
  'fourier', 'gauge', 'gradient', 'hamiltonian', 'heuristic', 'holography', 'induction',
  'inference', 'inflation', 'integral', 'invariant', 'isomorphism', 'lagrangian',
  'laplace', 'lemma', 'liquidity', 'manifold', 'markov', 'metric', 'mitochondri', 'monad',
  'monte carlo', 'morphism', 'neurotransmitter', 'ontology', 'osmosis', 'paradigm',
  'pathology', 'pharmacokinetic', 'phenotype', 'probabilistic', 'quantum', 'qubit',
  'recursion', 'regression', 'relativity', 'rheology', 'saponification', 'semantic',
  'stochastic', 'sublimation', 'superposition', 'syntax', 'tensor', 'theorem',
  'thermodynamic', 'topology', 'transistor', 'trophic', 'viscosity', 'wavefunction',
];

// Phrases whose everyday equivalent is genuinely several steps away.
const HARD_PHRASES = [
  ['machine learning', 2], ['neural network', 2], ['deep learning', 2],
  ['reinforcement learning', 2], ['natural language processing', 2],
  ['backpropagation', 3], ['back propagation', 3], ['graph theory', 2],
  ['differential equation', 2], ['linear algebra', 2], ['group theory', 2],
  ['set theory', 2], ['number theory', 2], ['probability distribution', 2],
  ['supply and demand', 1], ['opportunity cost', 1], ['compound interest', 1],
  ['immune system', 1], ['central limit', 2], ['big o', 1], ['binary search', 1],
  ['object oriented', 1], ['time complexity', 1], ['black hole', 1],
];

// An umbrella names a whole field, so the first teaching decision is
// where to enter it. That is simplification work in its own right.
const UMBRELLA = ['science', 'engineering', 'learning', 'theory', 'studies', 'analysis', 'economics', 'law', 'medicine', 'physics', 'mathematics', 'maths', 'chemistry', 'biology', 'computing', 'programming', 'psychology', 'philosophy', 'statistics'];

// Things a five year old has already met. These lower the effort.
const FAMILIAR = ['egg', 'water', 'ball', 'tie', 'shoe', 'bicycle', 'bike', 'cook', 'rice', 'plant', 'seed', 'rain', 'soap', 'bread', 'kite', 'guitar', 'drum', 'mirror', 'shadow', 'magnet', 'sugar', 'salt', 'clock', 'coin', 'toothbrush', 'sleep', 'fire', 'moon', 'sun'];

const FORMAL = /[=+^∫∂∑√≤≥<>]|\b(?:sigma|delta|epsilon|n\^2|o\(n\))\b/i;

function words(text) {
  return String(text || '').toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);
}

/**
 * Score a topic before anything is taught.
 * Returns the signals as well as the verdict, so the reason can be shown.
 */
export function assessTopic({ title = '', message = '', prior = [] } = {}) {
  const text = (String(title) + ' ' + String(message)).toLowerCase();
  const tokens = words(text);
  const seen = new Set(tokens);
  const signals = [];
  let score = 0;

  const abstractHits = ABSTRACT.filter(term => seen.has(term) || text.includes(term + ' '));
  if (abstractHits.length) {
    const weight = Math.min(3, abstractHits.length);
    score += weight;
    signals.push({ name: 'abstraction', weight, detail: abstractHits.slice(0, 6).join(', ') });
  }

  let phraseWeight = 0;
  const phraseHits = [];
  for (const [phrase, weight] of HARD_PHRASES) {
    if (text.includes(phrase)) { phraseWeight = Math.max(phraseWeight, weight); phraseHits.push(phrase); }
  }
  if (phraseWeight) {
    score += phraseWeight;
    signals.push({ name: 'domain distance', weight: phraseWeight, detail: phraseHits.join(', ') });
  }

  const umbrellaHits = UMBRELLA.filter(term => seen.has(term));
  if (umbrellaHits.length) {
    score += 1;
    signals.push({ name: 'breadth', weight: 1, detail: umbrellaHits.slice(0, 4).join(', ') });
  }

  if (FORMAL.test(text)) {
    score += 1;
    signals.push({ name: 'notation', weight: 1, detail: 'symbolic or formula language in the request' });
  }

  const familiarHits = FAMILIAR.filter(term => seen.has(term));
  if (familiarHits.length) {
    score -= 1;
    signals.push({ name: 'everyday anchor', weight: -1, detail: familiarHits.slice(0, 4).join(', ') });
  }

  // What Mind already holds on this subject is what an unfamiliar topic
  // can be hung on; it makes the lesson cheaper to get right, not easier.
  const known = prior.filter(entry => {
    const hay = [entry?.name, entry?.subject, entry?.properties?.subject, entry?.properties?.topic].filter(Boolean).join(' ').toLowerCase();
    if (!hay) return false;
    return words(hay).some(word => word.length > 3 && seen.has(word));
  });
  if (known.length) {
    const weight = Math.max(-2, -known.length);
    score += weight;
    signals.push({ name: 'prior knowledge', weight, detail: known.slice(0, 3).map(e => e.name).filter(Boolean).join('; ') || 'matching Mind entries' });
  }

  // Light needs positive evidence of an everyday anchor, not merely an absence
  // of difficulty: an unremarkable school topic still deserves a real explanation.
  const tier = score >= 2 ? 'deep' : score < 0 ? 'light' : 'standard';
  return { tier, score, signals, text: text.trim().slice(0, 200) };
}

/** The gateway mode a tier asks for. Study teaches JSON in every tier. */
export const TIER_MODES = { light: 'study-quick', standard: 'study', deep: 'study-deep' };

export function studyModeFor(tier) {
  return TIER_MODES[tier] || 'study';
}

/**
 * One line the tutor can be told about the tier. Deliberately short:
 * the prompt already carries the teaching rules, this only sets the
 * energy budget for this particular topic.
 */
export function effortGuidance(tier) {
  if (tier === 'deep') return 'This topic is far from everyday experience. Spend the extra care: pick the single simplest true starting point, connect it to something they already know, and resist compressing three ideas into one turn.';
  if (tier === 'light') return 'This topic sits close to everyday experience. Keep it brisk and concrete; do not inflate it into a lecture.';
  return '';
}
