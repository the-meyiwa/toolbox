// Shared execution contract. Domain stores remain authoritative.
export class ActionError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const copy = value => JSON.parse(JSON.stringify(value));
const stable = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
export function resolveStepInput(value, results, currentStep) {
  if (Array.isArray(value)) return value.map(item => resolveStepInput(item, results, currentStep));
  if (!value || typeof value !== 'object') return value;
  if ('$ref' in value) {
    const ref = value.$ref;
    if (Object.keys(value).length !== 1 || !ref || !Number.isInteger(ref.step) || ref.step < 0 || ref.step >= currentStep || !results[ref.step]?.success || typeof ref.path !== 'string') throw new ActionError('invalid_dependency', 'Reference a completed earlier step and an exact result field.');
    const segments = ref.path.split('.');
    if (segments.some(key => !key || ['__proto__','constructor','prototype'].includes(key))) throw new ActionError('invalid_dependency', 'Unsupported result field.');
    let result = results[ref.step];
    for (const key of segments) { if (result == null || !Object.hasOwn(result, key)) throw new ActionError('invalid_dependency', 'That result field was not produced.'); result = result[key]; }
    return copy(result);
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (['__proto__','constructor','prototype'].includes(key)) throw new ActionError('invalid_dependency', 'Unsupported input field.');
    return [key, resolveStepInput(item, results, currentStep)];
  }));
}
async function signature(value) {
  const serialized = stable(value);
  if (!globalThis.crypto?.subtle) return serialized;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
export function validateActionInput(value, schema, path = 'input') {
  if (!schema) {
    if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new ActionError('invalid_input', `${path}.${key} is not supported.`);
      validateActionInput(item, undefined, `${path}.${key}`);
    }
    return;
  }
  if (schema.enum && !schema.enum.includes(value)) throw new ActionError('invalid_input', `${path} has an unsupported value.`);
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (schema.type && type !== schema.type && !(schema.type === 'integer' && Number.isInteger(value))) throw new ActionError('invalid_input', `${path} must be ${schema.type}.`);
  if (type === 'string' && ((schema.minLength && value.trim().length < schema.minLength) || value.length > (schema.maxLength ?? Infinity))) throw new ActionError('invalid_input', `${path} has an invalid length.`);
  if (type === 'number' && (!Number.isFinite(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity))) throw new ActionError('invalid_input', `${path} is outside its allowed range.`);
  if (type === 'object') {
    for (const key of schema.required || []) if (value[key] === undefined) throw new ActionError('invalid_input', `${path}.${key} is required.`);
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key) || (schema.additionalProperties === false && !schema.properties?.[key])) throw new ActionError('invalid_input', `${path}.${key} is not supported.`);
      validateActionInput(item, schema.properties?.[key], `${path}.${key}`);
    }
  }
  if (type === 'array') {
    if (value.length > (schema.maxItems ?? Infinity)) throw new ActionError('invalid_input', `${path} contains too many items.`);
    value.forEach((item, index) => validateActionInput(item, schema.items, `${path}[${index}]`));
  }
}

export function createActionRuntime({ storage = () => globalThis.localStorage, account = () => 'local', authorize = () => true, lock } = {}) {
  const registry = new Map(), pending = new Map();
  let queue = Promise.resolve();
  const keyFor = owner => `toolbox_actions_v1:${encodeURIComponent(owner)}`;
  function read(owner) {
    const raw = storage()?.getItem(keyFor(owner));
    return raw ? JSON.parse(raw) : { receipts: {}, tasks: {} };
  }
  function save(owner, journal) {
    const store = storage();
    if (!store) throw new ActionError('storage_unavailable', 'Safe action tracking is unavailable. Nothing was changed.');
    // Keep durable deduplication receipts, but only recent actions retain full drafts for Undo.
    const finished = Object.values(journal.receipts).filter(receipt => receipt.result).sort((a, b) => b.at - a.at);
    for (const receipt of finished.slice(24)) {
      delete receipt.before;
      const { status, success, actionStatus, actionId, action, resource, verification, message, error, mayHaveChanged } = receipt.result;
      receipt.result = { status, success, actionStatus, actionId, action, resource, verification, message, error, mayHaveChanged, undo: { available: false } };
    }
    store.setItem(keyFor(owner), JSON.stringify(journal));
  }
  const checkOwner = owner => { if (account() !== owner) throw new ActionError('account_changed', 'Your account changed. Reopen this task before continuing.'); };
  // Task/Undo bookkeeping uses the same queue and cross-tab lock as action receipts.
  function updateJournal(owner, update) {
    const perform = () => { checkOwner(owner); const journal = read(owner); const result = update(journal); save(owner, journal); return result; };
    const run = () => lock ? lock(owner, perform) : perform();
    const promise = queue.then(run, run);
    queue = promise.catch(() => {});
    return promise;
  }
  const errorResult = (name, error, extra = {}) => ({ status: 'error', success: false, actionStatus: error.code === 'conflict' ? 'conflict' : 'failed', action: name, error: error.code || 'action_failed', message: error.message || 'The action could not be completed.', ...extra });
  function register(definition) {
    if (!definition?.name || !definition.inputSchema || typeof definition.execute !== 'function' || typeof definition.verify !== 'function') throw new Error('Actions require a name, input schema, executor and verifier.');
    if (registry.has(definition.name)) throw new Error(`Action already registered: ${definition.name}`);
    registry.set(definition.name, Object.freeze(definition));
  }
  function discover({ scope } = {}) {
    return [...registry.values()].filter(action => !action.internal && (!scope || action.domain === scope) && authorize(action, { scope })).map(({ name, domain, description, inputSchema, effects, requires }) => ({ name, domain, description, inputSchema, effects, requires }));
  }
  async function execute(name, input = {}, options = {}) {
    const owner = account(), definition = registry.get(name);
    if (!definition) return errorResult(name, new ActionError('unknown_action', 'This action is not available. Discover the available actions first.'));
    try {
      if ((options.scope && definition.domain !== options.scope) || !authorize(definition, options)) throw new ActionError('forbidden', 'This action is not allowed here.');
      validateActionInput(input, definition.inputSchema);
      if (options.signal?.aborted) throw new ActionError('cancelled', 'The action was cancelled before making changes.');
    } catch (error) { return errorResult(name, error); }
    const requestId = options.requestId || globalThis.crypto?.randomUUID?.() || `action-${Date.now()}-${Math.random()}`;
    if (typeof requestId !== 'string' || !requestId || requestId.length > 200) return errorResult(name, new ActionError('invalid_input', 'Invalid action request identifier.'));
    const fingerprint = await signature({ name, input, expectedVersion: options.expectedVersion });
    const inflightKey = `${owner}:${requestId}`;
    if (pending.has(inflightKey)) {
      const previous = pending.get(inflightKey);
      return previous.fingerprint === fingerprint ? previous.promise : errorResult(name, new ActionError('conflict', 'This request identifier already belongs to another action.'));
    }
    const perform = async () => {
      let receipt, attempted = false;
      const mutates = definition.effects?.some(effect => effect.startsWith('writes:'));
      try {
        checkOwner(owner);
        if (options.signal?.aborted) throw new ActionError('cancelled', 'The action was cancelled before making changes.');
        const journal = read(owner), previous = journal.receipts[requestId];
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw new ActionError('conflict', 'This request identifier already belongs to another action.');
          if (previous.result) return { ...copy(previous.result), replayed: true };
          throw new ActionError('interrupted', 'An earlier attempt was interrupted. Check the current item before retrying; it may already have changed.');
        }
        const before = definition.prepare ? await definition.prepare(input, options) : undefined;
        checkOwner(owner);
        if (options.expectedVersion !== undefined && before?.version !== options.expectedVersion) throw new ActionError('conflict', 'This item changed. Read the latest version before editing it.');
        if (definition.review && !options.reviewed && !(options.confirm && await options.confirm(definition, input))) return { status: 'pending', success: false, actionStatus: 'pending_approval', action: name, message: 'Review this change before applying it.' };
        receipt = { id: requestId, action: name, fingerprint, taskId: options.taskId || null, at: Date.now(), before, state: 'running' };
        if (mutates) { journal.receipts[requestId] = receipt; save(owner, journal); }
        checkOwner(owner);
        if (options.signal?.aborted) throw new ActionError('cancelled', 'The action was cancelled before making changes.');
        attempted = mutates;
        const output = await definition.execute(input, { ...options, requestId, before });
        checkOwner(owner);
        validateActionInput(output, definition.outputSchema || { type: 'object' }, 'result');
        if (output?.success === false || output?.status === 'error') throw new ActionError(output.error || 'action_failed', output.message || 'The action failed.');
        const verification = await definition.verify(input, output, { ...options, before });
        checkOwner(owner);
        if (!verification?.passed) throw new ActionError('verification_failed', 'The change could not be verified. Inspect the item before trying again.');
        const result = { ...output, status: 'success', success: true, actionStatus: 'succeeded', actionId: requestId, action: name, resource: verification.resource || null, verification, undo: { available: !!definition.undo && mutates } };
        if (mutates) {
          const fresh = read(owner); fresh.receipts[requestId] = { ...receipt, state: 'succeeded', result };
          save(owner, fresh);
        }
        return result;
      } catch (error) {
        const result = errorResult(name, error, { actionId: requestId, mayHaveChanged: attempted || error.code === 'interrupted' });
        if (receipt && account() === owner) {
          try { const fresh = read(owner); fresh.receipts[requestId] = { ...receipt, state: 'failed', result }; save(owner, fresh); } catch { /* Keep the running receipt: retries must not duplicate an uncertain save. */ }
        }
        return result;
      }
    };
    // A receiving interface may itself execute domain actions while mounting.
    const independent = definition.concurrent === true && definition.effects?.every(effect => effect === 'opens:interface' || effect.startsWith('reads:'));
    const run = () => independent ? perform() : lock ? lock(owner, perform) : perform();
    const promise = independent ? run() : queue.then(run, run);
    if (!independent) queue = promise.catch(() => {});
    pending.set(inflightKey, { fingerprint, promise });
    try { return await promise; } finally { pending.delete(inflightKey); }
  }
  async function undo(actionId, options = {}) {
    const owner = account(), receipt = read(owner).receipts[actionId];
    const action = registry.get(receipt?.action);
    if (!receipt?.result?.success || !action?.undo || !receipt.result.undo?.available) return errorResult('undo', new ActionError('not_found', 'This action cannot be undone.'));
    if ((options.scope && action.domain !== options.scope) || !authorize(action, options)) return errorResult('undo', new ActionError('forbidden', 'This action is not allowed here.'));
    if (receipt.undone) return receipt.undone;
    // Undo itself is an action: journaled, conflict checked and verified by the domain adapter.
    const name = `${action.name}.undo`;
    if (!registry.has(name)) register({ name, internal: true, domain: action.domain, description: 'Undo the previous change', inputSchema: { type: 'object', properties: { actionId: { type: 'string' } }, required: ['actionId'], additionalProperties: false }, effects: action.effects, requires: action.requires,
      execute: async input => { const target = read(account()).receipts[input.actionId]; if (target?.action !== action.name || !target.result?.undo?.available) throw new ActionError('forbidden', 'This action cannot be undone.'); return action.undo(target.before, target.result); }, verify: async (_input, output) => output.verification });
    const result = await execute(name, { actionId }, { ...options, requestId: `undo:${actionId}` });
    checkOwner(owner);
    if (result.success) await updateJournal(owner, fresh => { fresh.receipts[actionId].undone = result; });
    return result;
  }
  async function runTask({ id, title = 'Workspace task', steps = [] }, options = {}) {
    const owner = account();
    if (typeof id !== 'string' || !id || id.length > 100 || !Array.isArray(steps) || !steps.length || steps.length > 20) return errorResult('task', new ActionError('invalid_input', 'Give a task identifier and between one and twenty steps.'));
    const fingerprint = await signature(steps);
    checkOwner(owner);
    let task;
    try {
      task = await updateJournal(owner, journal => {
        const previous = journal.tasks[id];
        if (previous && previous.fingerprint !== fingerprint) throw new ActionError('conflict', 'This task identifier belongs to another plan.');
        const current = previous || { id, title, fingerprint, steps: copy(steps), results: [], status: 'pending' };
        journal.tasks[id] = current;
        return copy(current);
      });
    } catch (error) { return errorResult('task', error); }
    for (let index = 0; index < steps.length; index++) {
      if (task.results[index]?.success) continue;
      checkOwner(owner);
      const step = steps[index];
      // New attempts use a fresh key only for a known pre-mutation failure.
      const attempt = task.results[index]?.mayHaveChanged ? task.attempts?.[index] || 0 : (task.attempts?.[index] ?? -1) + 1;
      task.attempts ||= {}; task.attempts[index] = attempt;
      try {
        const input = resolveStepInput(step.input || {}, task.results, index);
        const expectedVersion = resolveStepInput(step.expectedVersion, task.results, index);
        task.results[index] = await execute(step.action, input, { ...options, taskId: id, expectedVersion, requestId: `${id}:${index}:${attempt}` });
      } catch (error) { task.results[index] = errorResult(step.action, error, { mayHaveChanged: false }); }
      checkOwner(owner);
      task.status = task.results[index].success ? 'running' : index ? 'partial' : 'failed';
      await updateJournal(owner, fresh => { fresh.tasks[id] = task; });
      if (!task.results[index].success) return copy(task);
    }
    task.status = 'succeeded'; await updateJournal(owner, fresh => { fresh.tasks[id] = task; });
    return copy(task);
  }
  return { register, discover, execute, undo, runTask, getTask: id => copy(read(account()).tasks[id] || null), has: name => registry.has(name) };
}
