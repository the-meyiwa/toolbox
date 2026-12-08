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

function getSupabaseEnv(): { url: string; anonKey: string } {
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  return {
    url: String(env?.VITE_SUPABASE_URL || '').trim().replace(/\/$/, ''),
    anonKey: String(env?.VITE_SUPABASE_ANON_KEY || '').trim(),
  };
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
    if (session.expiresAt && session.expiresAt <= Date.now()) return null;
    return session.accessToken;
  }
}
