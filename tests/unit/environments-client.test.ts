import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BACKEND_ORIGIN,
  EnvironmentsClient,
  EnvironmentsError,
  resolveEnvironmentsApiBase,
} from '@kernel/execution/environments-client';

describe('EnvironmentsClient (unit — mocked fetch)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('sends Bearer token and parses environment list', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ environments: [{ id: 'e1', name: 'Dev', status: 'running' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = new EnvironmentsClient({ getAccessToken: () => 'tok-123', apiBase: 'https://api.example' });
    const list = await client.listEnvironments();

    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe('e1');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example/api/environments');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-123');
  });

  it('translates 409 conflict, HTML fallback responses, and network failures into EnvironmentsError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: false, code: 'conflict', error: 'File changed remotely.' }), {
          status: 409,
        }),
      ),
    );
    const client = new EnvironmentsClient();
    await expect(
      client.writeFile('e1', { path: 'a.txt', content: 'hi', ifMatch: '"old"' }),
    ).rejects.toMatchObject({ code: 'conflict', status: 409 });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<!doctype html><html><body>SPA fallback</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    );
    await expect(client.getConfig()).rejects.toMatchObject({ code: 'provider_unavailable', status: 200 });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(client.getConfig()).rejects.toBeInstanceOf(EnvironmentsError);
    await expect(client.getConfig()).rejects.toMatchObject({ code: 'network_error' });
  });

  it('resolves backend origin directly on static Vercel preview hosts', () => {
    expect(resolveEnvironmentsApiBase('https://custom.example/')).toBe('https://custom.example');
    const origLocation = window.location;
    vi.stubGlobal('window', {
      ...window,
      location: { ...origLocation, hostname: 'toolbox-jsvsee4xo-obsession1.vercel.app' },
    });
    expect(resolveEnvironmentsApiBase()).toBe(DEFAULT_BACKEND_ORIGIN);
  });

  it('builds wss/ws URLs with short-lived ticket and persists activeEnvironmentId', () => {
    const client = new EnvironmentsClient({ apiBase: 'https://api.example' });
    expect(client.buildWsUrl('t-abc')).toBe('wss://api.example/api/environments/ws?ticket=t-abc');

    const observed: Array<string | null> = [];
    const unsub = client.subscribeActiveEnvironment((id) => observed.push(id));
    client.setActiveEnvironmentId('env-42');
    expect(client.getActiveEnvironmentId()).toBe('env-42');
    expect(localStorage.getItem('toolbox.v2.activeEnvironmentId')).toBe('env-42');
    expect(observed).toEqual(['env-42']);
    unsub();
  });
});
