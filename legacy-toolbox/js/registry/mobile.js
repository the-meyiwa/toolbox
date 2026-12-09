// Phone support describes a usable interface, independently of permissions.
export const DESKTOP_AUTHORING = new Set([
  'architecture-editor', 'container-planner', '3d-lab', 'uml-diagram',
  'flowchart', 'logic-lab', 'algorithm-lab', 'video-editor', 'ledger', 'podium',
]);
export const phoneViewport = () => typeof window !== 'undefined' && window.innerWidth <= 768;
export function mobileInterface(id) {
  if (id === 'code-playground') return 'assistant';
  return DESKTOP_AUTHORING.has(id) ? 'desktop' : 'universal';
}
export const interfaceAvailable = (id, mobile = phoneViewport()) => !mobile || mobileInterface(id) !== 'desktop';
