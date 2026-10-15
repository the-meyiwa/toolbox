// Stable public messages and codes; provider details stay in owner diagnostics.
export function assistantUnavailable(codes = []) {
  if(codes.includes('credits_exhausted'))return {status:429,code:'credits_exhausted',error:'Not enough Assistant credits for this request. Try a smaller request or wait for your monthly refill.'};
  if(codes.includes('platform_budget_exhausted'))return {status:429,code:'platform_budget_exhausted',error:'The shared OpenAI budget has reached its monthly safety limit. Your message is saved.'};
  if(codes.includes('credits_unavailable'))return {status:503,code:'credits_unavailable',error:'Assistant credits could not be checked. Your message is saved; try again shortly.'};
  if(codes.includes('credit_rate_limited'))return {status:429,code:'credit_rate_limited',error:'Please wait a moment while your current Assistant tasks finish.'};
  if (codes.includes('policy_migration_required')) return { status: 503, code: 'policy_migration_required', error: 'The Assistant needs a service update before it can answer. Your message is saved.' };
  if (codes.includes('provider_allowance_exhausted') && codes.every(c => ['provider_allowance_exhausted', 'api_key_missing'].includes(c))) return { status: 429, code: 'provider_allowance_exhausted', error: 'The Assistant has reached its available allowance. Your message is saved; try again after the allowance resets.' };
  if (codes.includes('request_size_limit') && codes.every(c => ['request_size_limit', 'api_key_missing'].includes(c))) return { status: 413, code: 'request_size_limit', error: 'This conversation is too large for the available models. Start a new chat or reduce the attachments.' };
  if (codes.length && codes.every(c => c === 'api_key_missing')) return { status: 503, code: 'provider_not_configured', error: 'The Assistant is not configured to answer yet. Your message is saved.' };
  return { status: 503, code: 'providers_unavailable', error: 'The Assistant could not get a response. Your message is saved; try again shortly.' };
}
