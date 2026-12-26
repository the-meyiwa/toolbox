/**
 * Production Configuration Validator & Secret Redaction Utilities for Loom Registry.
 *
 * Security Invariants:
 * - Rejects missing or weak secrets before serving production/staging traffic.
 * - Rejects `localhost` / `http://` URLs in `staging` and `production` environments.
 * - Never includes secret values in validation errors or structured logs.
 */

export type RegistryEnvironment = 'development' | 'staging' | 'production';

export interface RegistryEnvInput {
  REGISTRY_ENVIRONMENT?: string;
  REGISTRY_PUBLIC_URL?: string;
  REGISTRY_ALLOWED_ORIGINS?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  LOOM_REGISTRY_BACKEND_URL?: string;
  REGISTRY_DB?: unknown;
  FILES?: unknown;
}

export interface ValidatedRegistryConfig {
  environment: RegistryEnvironment;
  publicUrl: string;
  allowedOrigins: string[];
  metadataBackend: 'd1' | 'supabase' | 'memory';
  supabaseUrl: string;
  hasServiceRoleKey: boolean;
  hasR2Bucket: boolean;
}

export interface ConfigValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  config?: ValidatedRegistryConfig;
}

const LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i;

export function validateRegistryConfig(env: RegistryEnvInput): ConfigValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const rawEnv = (env.REGISTRY_ENVIRONMENT || 'development').trim().toLowerCase();
  if (rawEnv !== 'development' && rawEnv !== 'staging' && rawEnv !== 'production') {
    errors.push(`Invalid REGISTRY_ENVIRONMENT "${rawEnv}". Expected development, staging, or production.`);
  }
  const environment = (
    rawEnv === 'staging' || rawEnv === 'production' ? rawEnv : 'development'
  ) as RegistryEnvironment;

  const isStrictEnv = environment === 'staging' || environment === 'production';

  const supabaseUrl = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const publicUrl = (env.REGISTRY_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const allowedOrigins = (env.REGISTRY_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const hasD1 = Boolean(env.REGISTRY_DB);

  if (isStrictEnv) {
    if (!hasD1) {
      if (!supabaseUrl) {
        errors.push('Either REGISTRY_DB (D1) or SUPABASE_URL is required in staging and production.');
      } else if (!supabaseUrl.startsWith('https://')) {
        errors.push('SUPABASE_URL must use HTTPS in staging and production.');
      } else if (LOCALHOST_RE.test(supabaseUrl)) {
        errors.push('SUPABASE_URL cannot point to localhost in staging or production.');
      }

      if (!serviceKey || serviceKey.length < 20) {
        errors.push('SUPABASE_SERVICE_ROLE_KEY is required when using Supabase in staging and production.');
      }
    }

    if (!publicUrl) {
      errors.push('REGISTRY_PUBLIC_URL is required in staging and production.');
    } else if (!publicUrl.startsWith('https://') || LOCALHOST_RE.test(publicUrl)) {
      errors.push('REGISTRY_PUBLIC_URL must be a public HTTPS URL (never localhost) in staging and production.');
    }

    if (!env.FILES) {
      errors.push('Cloudflare R2 bucket binding FILES is required in staging and production.');
    }

    if (allowedOrigins.includes('*') && environment === 'production') {
      warnings.push('REGISTRY_ALLOWED_ORIGINS contains wildcard "*"; prefer explicit origins in production.');
    }
  } else {
    if (!hasD1 && !supabaseUrl) {
      warnings.push('Neither REGISTRY_DB nor SUPABASE_URL is set; development mode will use in-memory metadata store.');
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    ...(errors.length === 0
      ? {
          config: {
            environment,
            publicUrl: publicUrl || 'http://localhost:3000/api/loom-registry',
            allowedOrigins,
            metadataBackend: hasD1 ? 'd1' : supabaseUrl ? 'supabase' : 'memory',
            supabaseUrl,
            hasServiceRoleKey: serviceKey.length >= 20,
            hasR2Bucket: Boolean(env.FILES),
          },
        }
      : {}),
  };
}

const SENSITIVE_KEYS = new Set([
  'authorization',
  'token',
  'secret',
  'password',
  'privatekey',
  'privatekeypkcs8base64',
  'service_role_key',
  'supabase_service_role_key',
  'apikey',
  'cookie',
]);

/**
 * Recursively scrubs secret-bearing keys and Bearer/ltok tokens from structured log payloads.
 */
export function redactForLogs(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
      .replace(/ltok_[a-f0-9]+/gi, 'ltok_[REDACTED]');
  }
  if (Array.isArray(value)) {
    return value.map(redactForLogs);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactForLogs(v);
      }
    }
    return out;
  }
  return value;
}
