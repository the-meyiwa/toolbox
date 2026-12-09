/* ============================================================
   Code Tutor — progress

   Per account, on this device: steps completed (with when), the code
   last written for each step, the last step opened, and the days on
   which something was completed (for the streak).
   ============================================================ */

const KEY = 'toolbox.codeTutor.v1';
const MAX_CODE = 200_000;

const empty = () => ({ done: {}, code: {}, last: null, days: [], certs: {} });
const dayOf = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function createProgress(userId = 'anon', storage = globalThis.localStorage) {
  const key = `${KEY}:${userId}`;
  let state = empty();
  try { state = { ...empty(), ...JSON.parse(storage?.getItem(key) || 'null') }; } catch { /* storage unavailable or corrupt */ }
  const save = () => { try { storage?.setItem(key, JSON.stringify(state)); } catch { /* full or blocked */ } };

  return {
    get state() { return state; },
    isDone: (id) => !!state.done[id],
    doneCount: (steps) => steps.filter(s => state.done[s.id]).length,
    codeFor: (id) => state.code[id],
    saveCode(id, code) {
      if (typeof code !== 'string' || code.length > MAX_CODE) return;
      state.code[id] = code; save();
    },
    clearCode(id) { delete state.code[id]; save(); },
    open(id) { state.last = id; save(); },
    complete(id, at = Date.now()) {
      const first = !state.done[id];
      if (first) state.done[id] = at;
      const day = dayOf(at);
      if (!state.days.includes(day)) state.days = [...state.days, day].slice(-400);
      save();
      return first;
    },
    certify(pathId, at = Date.now()) { if (!state.certs[pathId]) { state.certs[pathId] = at; save(); return true; } return false; },
    /** Consecutive days, ending today or yesterday, on which a step was completed. */
    streak(now = Date.now()) {
      const days = new Set(state.days);
      let d = new Date(now);
      if (!days.has(dayOf(d))) d = new Date(d.getTime() - 86400000);
      let n = 0;
      while (days.has(dayOf(d))) { n++; d = new Date(d.getTime() - 86400000); }
      return n;
    },
    reset() { state = empty(); save(); },
  };
}
