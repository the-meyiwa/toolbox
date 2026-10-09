// Swiftling in its own thread: a program that never ends is stopped by
// terminating this worker, without freezing the page. One message in, one out:
//   { id, op: 'check', source }        → { id, diagnostics }
//   { id, op: 'run', source, stdin }   → { id, result: { diagnostics, stdout, stderr, exitCode } }
import { createSwift } from '../swiftling/src/index.js';

let ready = null;

self.onmessage = async ({ data }) => {
  const { id, op, source = '', stdin = '' } = data || {};
  try {
    // A failed start (the parser did not download) is retried on the next message.
    ready ||= createSwift().catch((error) => { ready = null; throw error; });
    const swift = await ready;
    if (op === 'check') {
      self.postMessage({ id, diagnostics: swift.check(source) });
      return;
    }
    const { diagnostics, stdout, stderr, exitCode } = swift.run(source, { stdin });
    self.postMessage({ id, result: { diagnostics, stdout, stderr, exitCode } });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
};
