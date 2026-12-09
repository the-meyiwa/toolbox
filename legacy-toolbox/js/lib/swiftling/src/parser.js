// Loads msf's parser (WebAssembly) once and turns Swift source into a Tree.
import { Tree } from './tree.js';

let modulePromise = null;

/** Starts loading the parser; safe to call repeatedly. `locateFile` lets a bundler place the .wasm. */
export function loadParser(options = {}) {
  if (!modulePromise) {
    modulePromise = import('../dist/msf-parse.mjs').then(({ default: factory }) => factory(options)).catch((error) => {
      modulePromise = null;  // a failed download must not fail every later call
      throw error;
    });
  }
  return modulePromise;
}

export async function parse(source) {
  const m = await loadParser();
  return parseWith(m, source);
}

/** Synchronous parse once the module has loaded — the checker and runner call this in a hot loop. */
export function parseWith(m, source) {
  const size = m.lengthBytesUTF8(source);
  const ptr = m._malloc(size + 1);
  let json = null;
  try {
    m.stringToUTF8(source, ptr, size + 1);
    const out = m._swift_parse(ptr, size);
    if (!out) throw new Error('The Swift parser ran out of memory.');
    json = m.UTF8ToString(out);
    m._free(out);
  } finally {
    m._free(ptr);
  }
  return new Tree(json, source);
}
