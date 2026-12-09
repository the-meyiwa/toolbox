// Explicit, DOM-free execution for tools whose existing calculations are local.
export function textCapability(modes, run, options = []) {
  return {
    describe: () => ({ kind: 'text', execution: 'local', modelRequired: false,
      modes: modes.map(([id, label]) => ({ id, label })), options }),
    async runHeadless(input, supplied = {}) {
      const text = String(input ?? '');
      if (text.length > 1000000) throw Error('Use at most 1,000,000 characters at a time.');
      const mode = supplied.mode || modes[0][0];
      if (!modes.some(([id]) => id === mode)) throw Error('Choose a supported mode.');
      for (const [key, value] of Object.entries(supplied)) {
        if (key === 'mode') continue;
        const field = options.find(field => field.key === key);
        if (!field || (field.options && !field.options.includes(value)) ||
          (field.type === 'text' && (typeof value !== 'string' || value.length > 100000)) ||
          (field.type === 'checkbox' && typeof value !== 'boolean')) throw Error(`Unsupported option: ${key}`);
      }
      return { text: String(await run(text, mode, supplied)), mode };
    },
  };
}
