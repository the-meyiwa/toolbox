// Only this public, credential-free reference route is shared at the edge.
// Assistant streams, private files and account API responses are never cached.
export function publicCacheKey(request) {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.pathname !== '/api/devices/lookup' || request.headers.has('Authorization') || request.headers.has('Cookie')) return null;
  if ([...url.searchParams.keys()].some(key => !['brand', 'model', 'gtin', 'icecatId'].includes(key))) return null;
  url.searchParams.sort();
  return new Request(url.href, { method: 'GET' });
}
