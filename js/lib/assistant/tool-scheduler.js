// Only known read-only calls may overlap. Unknown tools and mutations are barriers.
const READ_ONLY = new Set(['browse_web', 'find_toolbox_tools', 'discover_actions', 'lookup_compound', 'lookup_element', 'anatomy_lookup', 'medical_context', 'search_diseases', 'search_3d_models', 'read_document', 'list_files', 'search_files', 'business_calc', 'evaluate_math_expression', 'calculate_math', 'unit_converter', 'calculate_financial', 'calculate_chemistry']);
export async function scheduleToolCalls(calls, execute, signal, concurrency = 4) {
  const results = new Array(calls.length);
  const run = async i => {
    results[i] = signal?.aborted ? { status: 'error', message: 'Stopped.' } : await execute(calls[i]);
  };
  for (let i = 0; i < calls.length;) {
    if (!READ_ONLY.has(calls[i].function.name)) { await run(i++); continue; }
    let end = i;
    while (end < calls.length && READ_ONLY.has(calls[end].function.name)) end++;
    let next = i;
    await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), end - i) }, async () => {
      while (next < end) await run(next++);
    }));
    i = end;
  }
  return results;
}
