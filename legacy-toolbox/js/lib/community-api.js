import { getCurrentUser, getSupabaseConfig, refreshUserSession } from './supabase.js';

// Community features share the signed-in account and the existing Supabase transport.
export async function communityRequest(path, { method = 'POST', body, signal, ownerId, anonymous = false, headers: extra = {} } = {}) {
  const started = getCurrentUser()?.id || null;
  if (ownerId && started !== ownerId) throw new DOMException('Account changed.', 'AbortError');
  if (!anonymous && !started) throw new Error('Sign in to use this feature.');
  const config = getSupabaseConfig();
  if (!config?.url || !config?.anonKey) throw new Error('Account services are not configured. Try again later.');
  for (let attempt = 0; attempt < 2; attempt++) {
    const user = getCurrentUser();
    if ((user?.id || null) !== started) throw new DOMException('Account changed.', 'AbortError');
    const timeout = AbortSignal.timeout(45000);
    const response = await fetch(`${config.url}${path}`, { method, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { apikey: config.anonKey, Authorization: `Bearer ${user?.token || config.anonKey}`, ...(body instanceof Blob ? {} : { 'Content-Type': 'application/json' }), ...extra },
      body: body == null ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
    if (response.status === 401 && !attempt && user?.refreshToken) { await refreshUserSession(); continue; }
    const result = response.status === 204 ? null : await response.json().catch(() => null);
    if ((getCurrentUser()?.id || null) !== started) throw new DOMException('Account changed.', 'AbortError');
    if (!response.ok) { const error = new Error(result?.message || result?.error || 'This feature could not be reached. Try again.'); error.status = response.status; error.code = result?.code; throw error; }
    return result;
  }
}
export const communityRpc = (name, args = {}, options) => communityRequest(`/rest/v1/rpc/${encodeURIComponent(name)}`, { ...options, body: args });
