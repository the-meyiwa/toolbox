/** Retrieve evidence from the same datasets used by the medical explorers.
 * Explicit terms keep a symptom search from masquerading as a diagnosis.
 */
export const MEDICAL_CONTEXT_DECLARATION = {
  name: 'medical_context',
  description: 'Connect anatomy, injury/pathology and drug evidence in one lookup. Pass named structures, conditions or symptoms, and compounds separately. Returns dataset evidence and gaps, never a diagnosis or validated treatment protocol. Use browse_web for current guidelines, procedures, dosing and interactions.',
  parameters: {
    type: 'object',
    properties: {
      structures: { type: 'array', items: { type: 'string' }, description: 'Up to 4 exact anatomical structures, e.g. femur, sciatic nerve.' },
      conditions: { type: 'array', items: { type: 'string' }, description: 'Up to 4 conditions, injuries or symptoms.' },
      compounds: { type: 'array', items: { type: 'string' }, description: 'Up to 4 named drugs or compounds.' },
    },
  },
};

export async function medicalContext(args = {}, { anatomyLookup, lookupCompound, searchDiseases }) {
  const terms = value => [...new Set((Array.isArray(value) ? value : []).filter(v => typeof v === 'string').map(v => v.trim().slice(0, 160)).filter(Boolean))].slice(0, 4);
  const requests = [
    ...terms(args.structures).map(query => ({ kind: 'anatomy', query, read: () => anatomyLookup({ query }) })),
    ...terms(args.conditions).map(query => ({ kind: 'pathology', query, read: () => {
      const diseases = searchDiseases(query, { limit: 3 });
      return { status: diseases.length ? 'success' : 'not_found', source: 'Toolbox diseases and pathology database', diseases };
    } })),
    ...terms(args.compounds).map(query => ({ kind: 'compound', query, read: () => lookupCompound({ query }) })),
  ];
  if (!requests.length) return { status: 'error', message: 'Provide named structures, conditions or compounds to look up.' };
  const evidence = await Promise.all(requests.map(async ({ kind, query, read }) => {
    try { return { kind, query, result: await read() }; }
    catch { return { kind, query, result: { status: 'error', message: 'This dataset could not be read.' } }; }
  }));
  const gaps = evidence.filter(e => e.result.status !== 'success').map(e => `${e.kind}: ${e.query}`);
  return {
    status: gaps.length === evidence.length ? 'not_found' : 'success', gaps,
    limitations: ['Search matches are not diagnoses or ranked differentials.', 'Anatomy meshes are reference models, not patient imaging.', 'Compound identity and chemistry do not establish safe dosing, interactions or treatment suitability.', 'Local management summaries are not current hospital protocols.'],
    message: 'Connect the retrieved anatomy to the condition and drug mechanism, distinguishing source facts from inference. Report gaps. For treatment, dose, contraindications or hospital procedures, verify current authoritative guidance using browse_web and cite it. Use explore_anatomy with the named structures when a 3D view helps; do not claim this evidence establishes a diagnosis.',
    evidence,
  };
}
