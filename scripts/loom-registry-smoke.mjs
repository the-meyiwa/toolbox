#!/usr/bin/env node
/**
 * Real HTTP-level external smoke test runner for a deployed Loom Package Registry.
 * Usage: node scripts/loom-registry-smoke.mjs --url https://<host>/api/loom-registry
 */

function parseUrlArg(argv) {
  const idx = argv.indexOf('--url');
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1].replace(/\/+$/, '');
  return (process.env.LOOM_REGISTRY_SMOKE_URL || '').replace(/\/+$/, '');
}

async function runCheck(name, url, init, expectedStatuses) {
  const t0 = performance.now();
  const res = await fetch(url, init);
  const latencyMs = Number((performance.now() - t0).toFixed(1));
  const requestId = res.headers.get('x-request-id') || 'none';
  const ok = expectedStatuses.includes(res.status);
  let bodyPreview = '';
  try {
    bodyPreview = (await res.text()).slice(0, 140);
  } catch {
    bodyPreview = '';
  }
  return { name, url, status: res.status, expectedStatuses, ok, latencyMs, requestId, bodyPreview };
}

async function main() {
  const baseUrl = parseUrlArg(process.argv.slice(2));
  if (!baseUrl) {
    console.error('Usage: node scripts/loom-registry-smoke.mjs --url https://<host>/api/loom-registry');
    process.exit(1);
  }

  const checks = [
    ['GET /v1/health', `${baseUrl}/v1/health`, { method: 'GET' }, [200]],
    ['GET /v1/metrics', `${baseUrl}/v1/metrics`, { method: 'GET' }, [200]],
    ['GET /v1/packages', `${baseUrl}/v1/packages?limit=5`, { method: 'GET' }, [200]],
    ['GET /v1/publishers', `${baseUrl}/v1/publishers`, { method: 'GET' }, [200]],
    ['GET /v1/advisories', `${baseUrl}/v1/advisories`, { method: 'GET' }, [200]],
    ['OPTIONS /v1/packages (CORS)', `${baseUrl}/v1/packages`, { method: 'OPTIONS' }, [204]],
    [
      'POST /v1/packages (unauth rejected)',
      `${baseUrl}/v1/packages`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      [401],
    ],
  ];

  const results = [];
  let failed = 0;
  for (const [name, url, init, expected] of checks) {
    const r = await runCheck(name, url, init, expected);
    results.push(r);
    if (!r.ok) failed += 1;
    console.log(
      `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  status=${r.status}  latency=${r.latencyMs}ms  reqId=${r.requestId}`,
    );
  }

  if (failed > 0) {
    console.error(`\nSmoke suite failed: ${failed} of ${results.length} checks failed.`);
    process.exit(1);
  }
  console.log(`\nSmoke suite passed: ${results.length}/${results.length} checks succeeded.`);
}

main().catch((err) => {
  console.error('Smoke test runner error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
