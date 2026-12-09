/* Resource profiles and templates for Development Environments.
   Single source of truth: the config endpoint, quota checks and every provider read from here.
   Profile sizes are proposals; whether a provider can honour them (and what they cost) is decided
   by the provider account, not by this file. Nothing here provisions anything. */

export const RESOURCE_PROFILES = Object.freeze({
  basic: Object.freeze({ id: 'basic', label: 'Basic', cpu: 1, memoryGb: 2, diskGb: 10, description: 'Light scripting and small projects.' }),
  standard: Object.freeze({ id: 'standard', label: 'Standard', cpu: 2, memoryGb: 4, diskGb: 20, description: 'Everyday development and web projects.' }),
  advanced: Object.freeze({ id: 'advanced', label: 'Advanced', cpu: 4, memoryGb: 8, diskGb: 40, description: 'Larger builds and heavier workloads.' }),
});

export const ENVIRONMENT_TEMPLATES = Object.freeze({
  general: Object.freeze({ id: 'general', label: 'General', description: 'A clean Linux workspace with common tools.', setup: [] }),
  node: Object.freeze({
    id: 'node', label: 'Node.js', description: 'Node.js project with npm.',
    setup: ['test -f package.json || npm init -y >/dev/null 2>&1 || true'],
  }),
  python: Object.freeze({
    id: 'python', label: 'Python', description: 'Python project with a virtual environment.',
    setup: ['test -d .venv || python3 -m venv .venv >/dev/null 2>&1 || true'],
  }),
  web: Object.freeze({
    id: 'web', label: 'Web', description: 'HTML, CSS and JavaScript with a local preview.',
    setup: ['test -f index.html || printf "<!doctype html>\\n<title>New page</title>\\n<h1>Hello</h1>\\n" > index.html'],
  }),
});

export const WORKSPACE_DIR_NAME = 'workspace';

export function listProfiles() {
  return Object.values(RESOURCE_PROFILES);
}

export function listTemplates() {
  return Object.values(ENVIRONMENT_TEMPLATES).map(({ id, label, description }) => ({ id, label, description }));
}

export function resolveProfile(id) {
  return RESOURCE_PROFILES[String(id || 'basic')] || null;
}

export function resolveTemplate(id) {
  return ENVIRONMENT_TEMPLATES[String(id || 'general')] || null;
}

/** Environment service limits. Tunable per deployment through environment variables. */
export function readLimits(env = process.env) {
  const int = (v, d, min, max) => {
    const n = Number.parseInt(String(v ?? ''), 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
  };
  return {
    maxEnvironmentsPerUser: int(env.TOOLBOX_ENV_MAX_PER_USER, 2, 1, 20),
    maxRunningPerUser: int(env.TOOLBOX_ENV_MAX_RUNNING_PER_USER, 1, 1, 10),
    maxTerminalsPerEnvironment: int(env.TOOLBOX_ENV_MAX_TERMINALS, 6, 1, 20),
    idleStopMinutes: int(env.TOOLBOX_ENV_IDLE_STOP_MINUTES, 30, 5, 24 * 60),
    maxFileBytes: int(env.TOOLBOX_ENV_MAX_FILE_BYTES, 8 * 1024 * 1024, 1024, 64 * 1024 * 1024),
    execTimeoutMaxMs: int(env.TOOLBOX_ENV_EXEC_TIMEOUT_MAX_MS, 120_000, 1000, 600_000),
    wsTicketTtlMs: int(env.TOOLBOX_ENV_WS_TICKET_TTL_MS, 60_000, 5_000, 300_000),
    previewTtlSeconds: int(env.TOOLBOX_ENV_PREVIEW_TTL_SECONDS, 3600, 60, 86_400),
    requestsPerMinute: int(env.TOOLBOX_ENV_REQUESTS_PER_MINUTE, 240, 10, 5000),
    createsPerHour: int(env.TOOLBOX_ENV_CREATES_PER_HOUR, 6, 1, 100),
  };
}
