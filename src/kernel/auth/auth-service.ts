import { createPersistedStore, createStore, type Store } from '../store';

export interface UserSession {
  userId: string;
  email: string;
  displayName: string;
  username?: string;
  avatarUrl?: string;
  profilePicture?: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
}

export interface AuthState {
  status: 'guest' | 'authenticated';
  configured: boolean;
  user: UserSession | null;
  error: string | null;
}

const SESSION_KEY = 'toolbox.v2.auth_session';
const LEGACY_SUPABASE_SESSION_KEY = 'toolbox_supabase_session';
const LEGACY_ALT_SESSION_KEY = 'supabase_auth_session';
const DEFAULT_SUPABASE_URL = 'https://ssoruyruzbvgyondxlgj.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_iZcbpvF209tCXSuqNm4Ckw_xOFFMM-S';
const OWNER_EMAILS = new Set([
  'meyigbenee@gmail.com',
  'meyigbenee@icloud.com',
  'laoluwaabiodun1@gmail.com',
]);

export function getSupabaseEnv(): { url: string; anonKey: string } {
  const customUrl =
    (typeof localStorage !== 'undefined' && localStorage.getItem('toolbox_supabase_url')) || '';
  const customKey =
    (typeof localStorage !== 'undefined' && localStorage.getItem('toolbox_supabase_anon_key')) || '';
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  return {
    url: String(customUrl || env?.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL)
      .trim()
      .replace(/\/$/, ''),
    anonKey: String(customKey || env?.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim(),
  };
}

function defaultUsernameFor(email: string, existing?: string): string {
  const lower = email.toLowerCase().trim();
  if (OWNER_EMAILS.has(lower)) return 'madselkie';
  if (existing && existing.trim()) return existing.trim().toLowerCase().replace(/^@/, '');
  return (lower.split('@')[0] || 'user').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'user';
}

function parseJwtExpiryMs(token: string): number | undefined {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return undefined;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      exp?: unknown;
    };
    return typeof payload.exp === 'number' && payload.exp > 0 ? payload.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Mirrors a Rebirth UserSession into the EXACT shape that legacy-toolbox/js/lib/supabase.js
 * expects in `toolbox_supabase_session` (`id`, `email`, `token`, `refreshToken`, `username`,
 * `displayName`, `avatarUrl`, `profilePicture`, `user_metadata`), so all 100+ legacy tools,
 * `/Online` S3 storage, Notes sync, Mind, Mail, and Conversations authenticate seamlessly.
 */
function mirrorLegacySupabaseSession(
  rawResponse: Record<string, unknown> | null,
  session: UserSession | null,
  dispatchEvent = true,
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!session) {
      localStorage.removeItem(LEGACY_SUPABASE_SESSION_KEY);
      localStorage.removeItem(LEGACY_ALT_SESSION_KEY);
      localStorage.removeItem('sb-ssoruyruzbvgyondxlgj-auth-token');
      localStorage.setItem('toolbox_storage_mode', 'local');
      if (dispatchEvent && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(new CustomEvent('toolbox:authchange', { detail: { user: null } }));
        window.dispatchEvent(
          new CustomEvent('toolbox:storagemodechange', { detail: { mode: 'local' } }),
        );
      }
      return;
    }

    const email = session.email.toLowerCase().trim();
    const isOwner = OWNER_EMAILS.has(email);
    const rawUser = (rawResponse?.user as Record<string, unknown> | undefined) || {};
    const rawMeta = (rawUser.user_metadata as Record<string, unknown> | undefined) || {};
    const username = defaultUsernameFor(
      email,
      session.username || (typeof rawMeta.username === 'string' ? rawMeta.username : undefined),
    );
    const displayName = isOwner
      ? 'madselkie'
      : session.displayName ||
        (typeof rawMeta.display_name === 'string' ? rawMeta.display_name : '') ||
        (typeof rawMeta.full_name === 'string' ? rawMeta.full_name : '') ||
        email.split('@')[0] ||
        'User';
    const avatarUrl =
      session.avatarUrl ??
      (typeof rawMeta.avatar_url === 'string' ? rawMeta.avatar_url : undefined) ??
      (typeof rawMeta.picture === 'string' ? rawMeta.picture : undefined) ??
      '';
    const profilePicture =
      session.profilePicture ||
      (typeof rawMeta.profile_picture === 'string' ? rawMeta.profile_picture : '') ||
      'default';

    const payload = {
      id: session.userId,
      email,
      token: session.accessToken,
      access_token: session.accessToken,
      refreshToken: session.refreshToken || '',
      refresh_token: session.refreshToken || '',
      expiresAt: session.expiresAt,
      expires_at: session.expiresAt ? Math.floor(session.expiresAt / 1000) : undefined,
      username,
      displayName,
      avatarUrl,
      profilePicture,
      createdAt:
        typeof rawUser.created_at === 'string' ? rawUser.created_at : new Date().toISOString(),
      user_metadata: {
        ...rawMeta,
        username,
        display_name: displayName,
        full_name: displayName,
        ...(avatarUrl ? { avatar_url: avatarUrl, picture: avatarUrl } : {}),
        profile_picture: profilePicture,
      },
      user: {
        ...rawUser,
        id: session.userId,
        email,
        user_metadata: {
          ...rawMeta,
          username,
          display_name: displayName,
          full_name: displayName,
        },
      },
    };

    const encoded = JSON.stringify(payload);
    localStorage.setItem(LEGACY_SUPABASE_SESSION_KEY, encoded);
    localStorage.setItem(LEGACY_ALT_SESSION_KEY, encoded);
    if (dispatchEvent && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('toolbox:authchange', { detail: { user: payload } }));
    }
  } catch {
    // ignore storage quota errors
  }
}

/** Reads an existing legacy `toolbox_supabase_session` into a Rebirth `UserSession`. */
export function readLegacySupabaseSession(): UserSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LEGACY_SUPABASE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const token =
      (typeof parsed.token === 'string' && parsed.token) ||
      (typeof parsed.access_token === 'string' && parsed.access_token) ||
      '';
    const rawUser = (parsed.user as Record<string, unknown> | undefined) || {};
    const userId =
      (typeof parsed.id === 'string' && parsed.id) ||
      (typeof rawUser.id === 'string' && rawUser.id) ||
      '';
    const email =
      (typeof parsed.email === 'string' && parsed.email) ||
      (typeof rawUser.email === 'string' && rawUser.email) ||
      '';
    if (!token || !userId || !email) return null;
    const meta =
      (parsed.user_metadata as Record<string, unknown> | undefined) ||
      (rawUser.user_metadata as Record<string, unknown> | undefined) ||
      {};
    const isOwner = OWNER_EMAILS.has(email.toLowerCase().trim());
    const displayName = isOwner
      ? 'madselkie'
      : String(
          parsed.displayName ||
            meta.display_name ||
            meta.full_name ||
            meta.name ||
            email.split('@')[0] ||
            'User',
        );
    const username = defaultUsernameFor(
      email,
      typeof parsed.username === 'string'
        ? parsed.username
        : typeof meta.username === 'string'
          ? meta.username
          : undefined,
    );
    const refreshToken =
      (typeof parsed.refreshToken === 'string' && parsed.refreshToken) ||
      (typeof parsed.refresh_token === 'string' && parsed.refresh_token) ||
      undefined;
    const expiresAt =
      typeof parsed.expiresAt === 'number'
        ? parsed.expiresAt
        : typeof parsed.expires_at === 'number'
          ? parsed.expires_at * 1000
          : parseJwtExpiryMs(token);
    return {
      userId,
      email: email.toLowerCase().trim(),
      displayName,
      username,
      avatarUrl:
        typeof parsed.avatarUrl === 'string'
          ? parsed.avatarUrl
          : typeof meta.avatar_url === 'string'
            ? meta.avatar_url
            : undefined,
      profilePicture:
        typeof parsed.profilePicture === 'string'
          ? parsed.profilePicture
          : typeof meta.profile_picture === 'string'
            ? meta.profile_picture
            : undefined,
      accessToken: token,
      refreshToken,
      expiresAt,
    };
  } catch {
    return null;
  }
}

function sanitizeSession(raw: unknown): UserSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.userId !== 'string' ||
    typeof obj.email !== 'string' ||
    typeof obj.accessToken !== 'string' ||
    !obj.userId ||
    !obj.accessToken
  ) {
    return null;
  }
  const email = obj.email.toLowerCase().trim();
  const isOwner = OWNER_EMAILS.has(email);
  return {
    userId: obj.userId,
    email,
    displayName: isOwner
      ? 'madselkie'
      : typeof obj.displayName === 'string' && obj.displayName
        ? obj.displayName
        : email.split('@')[0] || 'User',
    username: defaultUsernameFor(
      email,
      typeof obj.username === 'string' ? obj.username : undefined,
    ),
    avatarUrl: typeof obj.avatarUrl === 'string' ? obj.avatarUrl : undefined,
    profilePicture: typeof obj.profilePicture === 'string' ? obj.profilePicture : undefined,
    accessToken: obj.accessToken,
    refreshToken: typeof obj.refreshToken === 'string' ? obj.refreshToken : undefined,
    expiresAt:
      typeof obj.expiresAt === 'number' ? obj.expiresAt : parseJwtExpiryMs(obj.accessToken),
  };
}

export class AuthService {
  readonly store: Store<AuthState>;
  private readonly persistedSession: Store<UserSession | null>;
  private refreshPromise: Promise<UserSession | null> | null = null;
  private syncingLegacy = false;

  constructor() {
    const { url, anonKey } = getSupabaseEnv();
    const configured = Boolean(url && anonKey);
    this.persistedSession = createPersistedStore<UserSession | null>(
      SESSION_KEY,
      null,
      sanitizeSession,
    );
    let existing = this.persistedSession.getState();
    const legacyExisting = readLegacySupabaseSession();
    // Adopt an existing legacy Toolbox session if Rebirth has none yet, or refresh metadata from it.
    if (!existing && legacyExisting) {
      existing = legacyExisting;
      this.persistedSession.setState(existing);
    } else if (existing) {
      // Ensure legacy `toolbox_supabase_session` is hydrated in the exact format legacy tools read.
      mirrorLegacySupabaseSession(null, existing, false);
    }

    this.store = createStore<AuthState>({
      status: existing ? 'authenticated' : 'guest',
      configured,
      user: existing,
      error: null,
    });

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('toolbox:authchange', () => {
        if (this.syncingLegacy) return;
        this.syncFromLegacySession();
      });
    }

    if (existing?.refreshToken && existing.expiresAt && existing.expiresAt <= Date.now() + 60_000) {
      void this.refreshSession().catch(() => {});
    }
  }

  /** Reconciles Rebirth's AuthState with `toolbox_supabase_session` written by legacy modules / OAuth. */
  syncFromLegacySession(): UserSession | null {
    const legacy = readLegacySupabaseSession();
    const current = this.store.getState().user;
    if (!legacy) {
      if (current) {
        this.persistedSession.setState(null);
        this.store.setState((prev) => ({
          ...prev,
          status: 'guest',
          user: null,
          error: null,
        }));
      }
      return null;
    }
    const unchanged =
      current &&
      current.userId === legacy.userId &&
      current.accessToken === legacy.accessToken &&
      current.displayName === legacy.displayName &&
      current.username === legacy.username &&
      current.avatarUrl === legacy.avatarUrl &&
      current.profilePicture === legacy.profilePicture;
    if (!unchanged) {
      this.persistedSession.setState(legacy);
      this.store.setState((prev) => ({
        ...prev,
        status: 'authenticated',
        configured: true,
        user: legacy,
        error: null,
      }));
    }
    return legacy;
  }

  async signInWithPassword(email: string, password: string): Promise<UserSession> {
    const { url, anonKey } = getSupabaseEnv();
    if (!url || !anonKey) {
      const msg = 'Cloud authentication is not configured in this environment.';
      this.store.setState((prev) => ({ ...prev, error: msg }));
      throw new Error(msg);
    }

    const cleanEmail = email.trim().toLowerCase();
    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: cleanEmail, password }),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !data.access_token || !data.user) {
      const message =
        typeof data.error_description === 'string'
          ? data.error_description
          : typeof data.msg === 'string'
            ? data.msg
            : typeof data.message === 'string'
              ? data.message
              : 'Sign in failed.';
      this.store.setState((prev) => ({ ...prev, error: message }));
      throw new Error(message);
    }

    const userRecord = data.user as Record<string, unknown>;
    const meta = (userRecord.user_metadata as Record<string, unknown> | undefined) || {};
    const verifiedEmail = String(userRecord.email || cleanEmail).toLowerCase().trim();
    const isOwner = OWNER_EMAILS.has(verifiedEmail);
    const session: UserSession = {
      userId: String(userRecord.id || ''),
      email: verifiedEmail,
      displayName: isOwner
        ? 'madselkie'
        : String(meta.display_name || meta.full_name || verifiedEmail.split('@')[0] || 'User'),
      username: defaultUsernameFor(
        verifiedEmail,
        typeof meta.username === 'string' ? meta.username : undefined,
      ),
      avatarUrl:
        typeof meta.avatar_url === 'string'
          ? meta.avatar_url
          : typeof meta.picture === 'string'
            ? meta.picture
            : undefined,
      profilePicture:
        typeof meta.profile_picture === 'string' ? meta.profile_picture : 'default',
      accessToken: String(data.access_token),
      refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      expiresAt:
        typeof data.expires_in === 'number'
          ? Date.now() + data.expires_in * 1000
          : parseJwtExpiryMs(String(data.access_token)),
    };

    this.applySession(session, data);
    return session;
  }

  async signUpWithPassword(
    email: string,
    password: string,
  ): Promise<{ session: UserSession | null; requiresConfirmation: boolean }> {
    const { url, anonKey } = getSupabaseEnv();
    if (!url || !anonKey) {
      const msg = 'Cloud authentication is not configured in this environment.';
      this.store.setState((prev) => ({ ...prev, error: msg }));
      throw new Error(msg);
    }
    const cleanEmail = email.trim().toLowerCase();
    const redirectUrl = typeof window !== 'undefined' ? `${window.location.origin}/` : '';
    const res = await fetch(
      `${url}/auth/v1/signup${redirectUrl ? `?redirect_to=${encodeURIComponent(redirectUrl)}` : ''}`,
      {
        method: 'POST',
        headers: {
          apikey: anonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: cleanEmail, password }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const message =
        typeof data.error_description === 'string'
          ? data.error_description
          : typeof data.msg === 'string'
            ? data.msg
            : typeof data.message === 'string'
              ? data.message
              : 'Sign up failed.';
      this.store.setState((prev) => ({ ...prev, error: message }));
      throw new Error(message);
    }

    if (typeof data.access_token === 'string' && data.access_token && data.user) {
      const userRecord = data.user as Record<string, unknown>;
      const meta = (userRecord.user_metadata as Record<string, unknown> | undefined) || {};
      const verifiedEmail = String(userRecord.email || cleanEmail).toLowerCase().trim();
      const isOwner = OWNER_EMAILS.has(verifiedEmail);
      const session: UserSession = {
        userId: String(userRecord.id || ''),
        email: verifiedEmail,
        displayName: isOwner
          ? 'madselkie'
          : String(meta.display_name || meta.full_name || verifiedEmail.split('@')[0] || 'User'),
        username: defaultUsernameFor(
          verifiedEmail,
          typeof meta.username === 'string' ? meta.username : undefined,
        ),
        accessToken: data.access_token,
        refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
        expiresAt:
          typeof data.expires_in === 'number'
            ? Date.now() + data.expires_in * 1000
            : parseJwtExpiryMs(data.access_token),
      };
      this.applySession(session, data);
      return { session, requiresConfirmation: false };
    }
    this.store.setState((prev) => ({ ...prev, error: null }));
    return { session: null, requiresConfirmation: true };
  }

  signInWithOAuth(provider: 'google' | 'github'): string {
    const { url, anonKey } = getSupabaseEnv();
    if (!url || !anonKey) {
      throw new Error('Cloud authentication is not configured in this environment.');
    }
    const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/` : '';
    const authorizeUrl = `${url}/auth/v1/authorize?provider=${encodeURIComponent(provider)}&redirect_to=${encodeURIComponent(redirectTo)}`;
    if (typeof window !== 'undefined') {
      window.location.href = authorizeUrl;
    }
    return authorizeUrl;
  }

  signOut(): void {
    this.syncingLegacy = true;
    try {
      this.persistedSession.setState(null);
      mirrorLegacySupabaseSession(null, null, true);
      this.store.setState((prev) => ({
        ...prev,
        status: 'guest',
        user: null,
        error: null,
      }));
    } finally {
      this.syncingLegacy = false;
    }
  }

  private applySession(session: UserSession, rawResponse: Record<string, unknown> | null): void {
    this.syncingLegacy = true;
    try {
      this.persistedSession.setState(session);
      mirrorLegacySupabaseSession(rawResponse, session, true);
      this.store.setState({
        status: 'authenticated',
        configured: true,
        user: session,
        error: null,
      });
    } finally {
      this.syncingLegacy = false;
    }
  }

  getAccessToken(): string | null {
    const session = this.store.getState().user;
    if (!session) return null;
    if (session.expiresAt && session.expiresAt <= Date.now()) {
      if (session.refreshToken) {
        void this.refreshSession().catch(() => {});
      }
      return null;
    }
    if (session.expiresAt && session.expiresAt <= Date.now() + 60_000 && session.refreshToken) {
      void this.refreshSession().catch(() => {});
    }
    return session.accessToken;
  }

  async refreshSession(force = false): Promise<UserSession | null> {
    const current = this.store.getState().user;
    if (!current?.refreshToken) return null;
    if (!force && current.expiresAt && current.expiresAt > Date.now() + 60_000) {
      return current;
    }
    if (this.refreshPromise) return this.refreshPromise;

    const { url, anonKey } = getSupabaseEnv();
    if (!url || !anonKey) return null;

    this.refreshPromise = (async () => {
      try {
        const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST',
          headers: {
            apikey: anonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refresh_token: current.refreshToken }),
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok || typeof data.access_token !== 'string' || !data.access_token) {
          if (res.status === 400 || res.status === 401) {
            this.signOut();
          }
          return null;
        }
        const userRecord = (data.user as Record<string, unknown> | undefined) || {};
        const meta = (userRecord.user_metadata as Record<string, unknown> | undefined) || {};
        const nextEmail = String(userRecord.email || current.email).toLowerCase().trim();
        const isOwner = OWNER_EMAILS.has(nextEmail);
        const nextSession: UserSession = {
          userId: String(userRecord.id || current.userId),
          email: nextEmail,
          displayName: isOwner
            ? 'madselkie'
            : String(
                meta.display_name ||
                  meta.full_name ||
                  current.displayName ||
                  nextEmail.split('@')[0] ||
                  'User',
              ),
          username: defaultUsernameFor(
            nextEmail,
            typeof meta.username === 'string' ? meta.username : current.username,
          ),
          avatarUrl:
            typeof meta.avatar_url === 'string' ? meta.avatar_url : current.avatarUrl,
          profilePicture:
            typeof meta.profile_picture === 'string'
              ? meta.profile_picture
              : current.profilePicture,
          accessToken: data.access_token,
          refreshToken:
            typeof data.refresh_token === 'string' && data.refresh_token
              ? data.refresh_token
              : current.refreshToken,
          expiresAt:
            typeof data.expires_in === 'number'
              ? Date.now() + data.expires_in * 1000
              : parseJwtExpiryMs(data.access_token) ?? current.expiresAt,
        };
        this.applySession(nextSession, data);
        return nextSession;
      } catch {
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  async ensureValidAccessToken(forceRefresh = false): Promise<string | null> {
    const session = this.store.getState().user;
    if (!session) return null;
    const needsRefresh =
      forceRefresh ||
      (typeof session.expiresAt === 'number' && session.expiresAt <= Date.now() + 60_000);
    if (needsRefresh && session.refreshToken) {
      const refreshed = await this.refreshSession(forceRefresh);
      return refreshed?.accessToken ?? null;
    }
    if (typeof session.expiresAt === 'number' && session.expiresAt <= Date.now()) {
      return null;
    }
    return session.accessToken;
  }
}
