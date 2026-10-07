const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const identity = item => item.id || item.name;

/** Merge independent changes; never silently choose between competing edits to a record. */
export function mergeMindRevision(base, edited, current) {
  const result = { ...current };
  for (const field of ['rooms', 'entities', 'relationships', 'memberships', 'sources', 'suggestions', 'kinds']) {
    const original = new Map((base[field] || []).map(item => [identity(item), item]));
    const local = new Map((edited[field] || []).map(item => [identity(item), item]));
    const remote = new Map((current[field] || []).map(item => [identity(item), item]));
    for (const id of new Set([...original.keys(), ...local.keys()])) {
      const before = original.get(id), after = local.get(id), latest = remote.get(id);
      if (same(before, after)) continue;
      if (!same(before, latest) && !same(after, latest)) {
        throw Object.assign(new Error('This item changed in another tab. Your edit has been preserved; reopen the latest item before applying it.'), { code: 'MIND_CONFLICT', pendingGraph: edited, field, id });
      }
      if (after === undefined) remote.delete(id); else remote.set(id, after);
    }
    result[field] = [...remote.values()];
  }
  const rooms = new Set(result.rooms.map(item => item.id)), entities = new Set(result.entities.map(item => item.id));
  if (result.memberships.some(item => !rooms.has(item.roomId) || !entities.has(item.entityId) || item.parentId && !entities.has(item.parentId))
    || result.relationships.some(item => !entities.has(item.from) || !entities.has(item.to))) {
    throw Object.assign(new Error('A connected item was removed while you were editing. Your edit has been preserved; reopen the latest version before saving.'), { code: 'MIND_CONFLICT', pendingGraph: edited });
  }
  return result;
}
