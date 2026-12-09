// Small, account-scoped markup records; image bytes never enter this store.
const LIMIT = 360000;
export function cleanReview(value = {}) {
  if (!value || typeof value !== 'object') value = {};
  const strokes = (Array.isArray(value.strokes) ? value.strokes : []).slice(-80).flatMap(stroke => {
    if (!stroke || !Array.isArray(stroke.points)) return [];
    const points = stroke.points.filter((_,i,all)=>i%Math.max(1,Math.ceil(all.length/128))===0||i===all.length-1).filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)).map(p => p.map(n => Math.round(Math.max(0, Math.min(1, n))*10000)/10000));
    return points.length ? [{ color: /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : '#e5484d', points }] : [];
  });
  const comments = (Array.isArray(value.comments) ? value.comments : []).slice(-40).filter(c => typeof c?.text === 'string').map(c => ({ text: c.text.slice(0, 2000), at: Number(c.at) || 0 }));
  return { strokes, comments };
}
export async function reviewKey(ref, blob) {
  const identity = JSON.stringify([ref.key || ref.path || ref.id || ref.url || ref.name, ref.version || ref.contentVersion || ref.date || '', blob.size, blob.type]);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('');
}
function records(storage, owner) {
  try { const value = JSON.parse(storage.getItem(`toolbox.image-reviews.v1:${owner}`) || '[]'); return Array.isArray(value) ? value.filter(r => typeof r?.key === 'string').slice(-30) : []; } catch { return []; }
}
export function readReview(storage, owner, key) { return cleanReview(records(storage, owner).find(r => r.key === key)?.review); }
export function writeReview(storage, owner, key, review) {
  const items = records(storage, owner).filter(r => r.key !== key);
  const clean = cleanReview(review);
  if (clean.strokes.length || clean.comments.length) items.push({ key, review: clean });
  while (items.length > 30 || JSON.stringify(items).length > LIMIT) items.shift();
  storage.setItem(`toolbox.image-reviews.v1:${owner}`, JSON.stringify(items));
}
