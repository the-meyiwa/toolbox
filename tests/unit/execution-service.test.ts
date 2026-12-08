import { describe, expect, it } from 'vitest';
import {
  createSampleWasmAddModule,
  ExecutionService,
  type ExecutionProvider,
} from '@kernel/execution/execution-service';

describe('ExecutionService', () => {
  it('registers js-worker and wasm providers by default', () => {
    const svc = new ExecutionService();
    const ids = svc.listProviders().map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['js-worker', 'wasm']));
    expect(svc.getProvider('js-worker')?.available).toBe(true);
    expect(svc.getProvider('wasm')?.available).toBe(true);
  });

  it('executes JavaScript in an isolated sandbox worker context with captured stdout, args, and errors', async () => {
    const svc = new ExecutionService();
    const res = await svc.execute({
      runtime: 'js-worker',
      cwd: '/home/Projects',
      args: ['alpha'],
      env: { MODE: 'test' },
      code: "console.log('cwd=' + process.cwd, 'arg=' + process.argv[0], 'env=' + process.env.MODE); return 21 * 2;",
    });
    expect(res.exitCode).toBe(0);
    expect(res.outputs.map((o) => o.text)).toEqual([
      'cwd=/home/Projects arg=alpha env=test',
      '42',
    ]);

    const errRes = await svc.execute({
      runtime: 'js-worker',
      cwd: '/home',
      code: 'throw new Error("boom");',
    });
    expect(errRes.exitCode).toBe(1);
    expect(errRes.outputs.some((o) => o.stream === 'stderr' && o.text.includes('boom'))).toBe(true);
  });

  it('executes valid WebAssembly binary exports cleanly', async () => {
    const svc = new ExecutionService();
    const res = await svc.execute({
      runtime: 'wasm',
      code: '',
      cwd: '/home',
      binary: createSampleWasmAddModule(),
      entryExport: 'add',
      args: ['19', '23'],
    });
    expect(res.exitCode).toBe(0);
    expect(res.outputs[0]?.text).toBe('42');
  });

  it('supports registering custom ExecutionProviders', async () => {
    const svc = new ExecutionService();
    const custom: ExecutionProvider = {
      id: 'remote',
      label: 'Custom Remote Runner',
      available: true,
      description: 'Test custom provider',
      async execute(req) {
        return {
          exitCode: 0,
          durationMs: 1,
          providerId: 'remote',
          outputs: [{ stream: 'stdout', text: `remote:${req.code}`, at: Date.now() }],
        };
      },
    };
    svc.registerProvider(custom);
    const out = await svc.execute({ runtime: 'remote', cwd: '/home', code: 'ping' });
    expect(out.outputs[0]?.text).toBe('remote:ping');
  });
});
