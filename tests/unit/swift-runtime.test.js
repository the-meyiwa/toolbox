import test from 'node:test';
import assert from 'node:assert/strict';
import { compileAndRun } from '../../js/lib/playground/wandbox.js';
import { registerDevCommands } from '../../js/lib/playground/commands-dev.js';
import { Shell, BufferStream, StringInput } from '../../js/lib/playground/shell.js';
import { WorkspaceFS } from '../../js/lib/playground/vfs.js';

test('Swift runs the selected script with stdin, preserves diagnostics, and fails closed on incomplete service responses', async t => {
  const requests = [];
  let result = { code: 0, didExecute: true, buildResult: { code: 0, stdout: [], stderr: [] }, stdout: [{ text: 'Hello Swift' }], stderr: [] };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, body: options?.body && JSON.parse(options.body) });
    if (url.endsWith('/compilers/swift')) return Response.json([{ id: 'swiftnightly', semver: 'nightly' }, { id: 'arm-swift640', semver: '6.4.0' }, { id: 'swift603', semver: '6.0.3' }, { id: 'swift640', semver: '6.4.0' }]);
    return Response.json(result);
  });
  const vfs = new WorkspaceFS({ files: { 'Examples.swift': 'print(readLine() ?? "")', 'Main.swift': 'This unrelated script must not be compiled' } });
  const shell = new Shell({ vfs, host: {} });
  registerDevCommands(shell, {});
  const stdout = new BufferStream(), stderr = new BufferStream();
  assert.equal(await shell.execute('swift Examples.swift', { stdout, stderr, stdin: new StringInput('Input text\n') }), 0);
  assert.equal(stdout.toString(), 'Hello Swift\n');
  assert.match(stderr.toString(), /Compiler Explorer.*godbolt\.org/);
  assert.equal(requests[1].url, 'https://godbolt.org/api/compiler/swift640/compile');
  assert.equal(requests[1].body.source, vfs.readFile('Examples.swift'));
  assert.equal(requests[1].body.options.executeParameters.stdin, 'Input text\n');
  assert.equal(requests[1].body.allowStoreCodeDebug, false);
  const versionOut = new BufferStream();
  assert.equal(await shell.execute('swift --version', { stdout: versionOut, stderr: new BufferStream() }), 0);
  assert.match(versionOut.toString(), /Swift 6\.4\.0.*remote adapter/);
  assert.equal(requests.length, 2, 'version discovery must not submit any code');

  result = { code: 1, didExecute: false, stderr: [{ text: 'example.swift:2:3: error: expected expression' }] };
  const failed = await compileAndRun('swift', { main: 'Examples.swift', files: { 'Examples.swift': 'invalid code' } });
  assert.equal(failed.status, 1);
  assert.match(failed.compilerError, /Examples.swift:2:3: error/);
  assert.equal(failed.programOutput, '');
  result = { code: 0, didExecute: false };
  await assert.rejects(compileAndRun('swift', { main: 'Examples.swift', files: { 'Examples.swift': 'print(1)' } }), { code: 'ECOMPILER_UNAVAILABLE' });
  result = { code: 0, didExecute: true, stdout: [], stderr: [] };
  await compileAndRun('swift', { main: 'Async.swift', files: { 'Async.swift': '@main struct Demo {}' } });
  assert.equal(requests.at(-1).body.options.userArguments, '-parse-as-library');
  await compileAndRun('swift', { main: 'Text.swift', files: { 'Text.swift': 'print("@main is an attribute")' } });
  assert.equal(requests.at(-1).body.options.userArguments, '');
  t.mock.method(globalThis, 'fetch', async () => new Response('Unavailable', { status: 503 }));
  await assert.rejects(compileAndRun('swift', { main: 'Examples.swift', files: { 'Examples.swift': 'print(1)' } }), { code: 'ECOMPILER_UNAVAILABLE' });
});
