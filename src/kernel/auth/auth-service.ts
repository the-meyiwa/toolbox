import { createPersistedStore, createStore, type Store } from '../store';

export interface UserSession {
  userId: string;
  email: string;
  displayName: string;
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
const DEFAULT_SUPABASE_URL = 'https://ssoruyruzbvgyondxlgj.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_iZcbpvF209tCXSuqNm4Ckw_xOFFMM-S';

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

function mirrorLegacySupabaseSession(
  rawResponse: Record<string, unknown> | null,
  session: UserSession | null,
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!session) {
      localStorage.removeItem(LEGACY_SUPABASE_SESSION_KEY);
      return;
    }
    const payload = {
      access_token: session.accessToken,
      refresh_token: session.refreshToken || '',
      expires_at: session.expiresAt ? Math.floor(session.expiresAt / 1000) : undefined,
      user: (rawResponse?.user as Record<string, unknown> | undefined) || {
        id: session.userId,
        email: session.email,
        user_metadata: { full_name: session.displayName },
      },
    };
    localStorage.setItem(LEGACY_SUPABASE_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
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
  return {
    userId: obj.userId,
    email: obj.email,
    displayName:
      typeof obj.displayName === 'string' && obj.displayName
        ? obj.displayName
        : obj.email.split('@')[0] || 'User',
    accessToken: obj.accessToken,
    refreshToken: typeof obj.refreshToken === 'string' ? obj.refreshToken : undefined,
    expiresAt: typeof obj.expiresAt === 'number' ? obj.expiresAt : undefined,
  };
}

export class AuthService {
  readonly store: Store<AuthState>;
  private readonly persistedSession: Store<UserSession | null>;
  private refreshPromise: Promise<UserSession | null> | null = null;

  constructor() {
    const { url, anonKey } = getSupabaseEnv();
    const configured = Boolean(url && anonKey);
    this.persistedSession = createPersistedStore<UserSession | null>(
      SESSION_KEY,
      null,
      sanitizeSession,
    );
    const existing = this.persistedSession.getState();
    this.store = createStore<AuthState>({
      status: existing ? 'authenticated' : 'guest',
      configured,
      user: existing,
      error: null,
    });
    if (existing?.refreshToken && existing.expiresAt && existing.expiresAt <= Date.now() + 60_000) {
      void this.refreshSession().catch(() => {});
    }
  }

  async signInWithPassword(email: string, password: string): Promise<UserSession> {
    const { url, anonKey } = getSupabaseEnv();
    if (!url || !anonKey) {
      const msg = 'Cloud authentication is not configured in this environment.';
      this.store.setState((prev) => ({ ...prev, error: msg }));
      throw new Error(msg);
    }

    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !data.access_token || !data.user) {
      const message =
        typeof data.error_description === 'string'
          ? data.error_description
          : typeof data.msg === 'string'
            ? data.msg
            : 'Sign in failed.';
      this.store.setState((prev) => ({ ...prev, error: message }));
      throw new Error(message);
    }

    const userRecord = data.user as Record<string, unknown>;
    const session: UserSession = {
      userId: String(userRecord.id || ''),
      email: String(userRecord.email || email),
      displayName: String(
        (userRecord.user_metadata as Record<string, unknown> | undefined)?.full_name ||
          email.split('@')[0] ||
          'User',
      ),
      accessToken: String(data.access_token),
      refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      expiresAt:
        typeof data.expires_in === 'number'
          ? Date.now() + data.expires_in * 1000
          : undefined,
    };

    this.persistedSession.setState(session);
    mirrorLegacySupabaseSession(data, session);
    this.store.setState({
      status: 'authenticated',
      configured: true,
      user: session,
      error: null,
    });
    return session;
  }

  signOut(): void {
    this.persistedSession.setState(null);
    mirrorLegacySupabaseSession(null, null);
    this.store.setState((prev) => ({
      ...prev,
      status: 'guest',
      user: null,
      error: null,
    }));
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
        const nextSession: UserSession = {
          userId: String(userRecord.id || current.userId),
          email: String(userRecord.email || current.email),
          displayName: String(
            (userRecord.user_metadata as Record<string, unknown> | undefined)?.full_name ||
              current.displayName ||
              current.email.split('@')[0] ||
              'User',
          ),
          accessToken: data.access_token,
          refreshToken:
            typeof data.refresh_token === 'string' && data.refresh_token
              ? data.refresh_token
              : current.refreshToken,
          expiresAt:
            typeof data.expires_in === 'number'
              ? Date.now() + data.expires_in * 1000
              : current.expiresAt,
        };
        this.persistedSession.setState(nextSession);
        mirrorLegacySupabaseSession(data, nextSession);
        this.store.setState({
          status: 'authenticated',
          configured: true,
          user: nextSession,
          error: null,
        });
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
      forceRefresh || (typeof session.expiresAt === 'number' && session.expiresAt <= Date.now() + 60_000);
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
