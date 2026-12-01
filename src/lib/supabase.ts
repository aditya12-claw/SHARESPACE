import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Client-side Supabase client and Auth integration bridge.
 * Supports VITE_SUPABASE_URL paired with either VITE_SUPABASE_PUBLISHABLE_KEY
 * or VITE_SUPABASE_ANON_KEY (preferring VITE_SUPABASE_PUBLISHABLE_KEY).
 * Private server-side keys stay strictly inside src/server/.
 *
 * When env vars are unset or migrations are not yet applied, SHARESPACE
 * continues running smoothly in local SQLite Demo Mode fallback.
 */

export type SupabasePublicKeySource = 'publishable' | 'anon' | 'none';

export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
  keySource: SupabasePublicKeySource;
  configured: boolean;
  urlValid: boolean;
  strippedExtraPath: boolean;
}

export interface SupabaseSchemaCheckResult {
  configured: boolean;
  keySource: SupabasePublicKeySource;
  schemaReady: boolean;
  tablesVerified: string[];
  error: string | null;
}

export function normalizeSupabaseProjectUrl(raw: string): {
  url: string;
  valid: boolean;
  strippedExtraPath: boolean;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { url: '', valid: false, strippedExtraPath: false };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { url: '', valid: false, strippedExtraPath: false };
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return {
      url: parsed.origin,
      valid: true,
      strippedExtraPath: cleanPath.length > 0,
    };
  } catch {
    return { url: '', valid: false, strippedExtraPath: false };
  }
}

export function getSupabaseClientConfig(
  overrideEnv?: Record<string, string | undefined>
): SupabasePublicConfig {
  const env =
    overrideEnv ?? (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  const normalizedUrl = normalizeSupabaseProjectUrl(String(env.VITE_SUPABASE_URL || ''));
  const publishableKey = String(env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
  const legacyAnonKey = String(env.VITE_SUPABASE_ANON_KEY || '').trim();
  const anonKey = publishableKey || legacyAnonKey;
  const keySource: SupabasePublicKeySource = publishableKey
    ? 'publishable'
    : legacyAnonKey
      ? 'anon'
      : 'none';

  return {
    url: normalizedUrl.url,
    anonKey,
    keySource,
    urlValid: normalizedUrl.valid,
    strippedExtraPath: normalizedUrl.strippedExtraPath,
    configured: Boolean(normalizedUrl.valid && anonKey.length > 0),
  };
}

export function isSupabaseClientConfigured(): boolean {
  return getSupabaseClientConfig().configured;
}

let cachedBrowserClient: SupabaseClient | null = null;
let cachedConfigKey = '';

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseClientConfig();
  if (!cfg.configured) return null;

  const key = `${cfg.url}|${cfg.anonKey}`;
  if (!cachedBrowserClient || cachedConfigKey !== key) {
    cachedBrowserClient = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    cachedConfigKey = key;
  }
  return cachedBrowserClient;
}

/**
 * Lightweight, read-only schema probe against Supabase public tables seeded by
 * migrations 001–005. Only returns schemaReady: true when both `categories`
 * and `platform_settings` respond cleanly, preventing broken screens if keys are
 * added before the SQL migrations have been run in the Supabase SQL Editor.
 */
export async function verifySupabaseSchemaReady(): Promise<SupabaseSchemaCheckResult> {
  const cfg = getSupabaseClientConfig();
  if (!cfg.configured) {
    return {
      configured: false,
      keySource: cfg.keySource,
      schemaReady: false,
      tablesVerified: [],
      error: 'Public Supabase keys are not configured.',
    };
  }

  const client = getSupabaseClient();
  if (!client) {
    return {
      configured: false,
      keySource: cfg.keySource,
      schemaReady: false,
      tablesVerified: [],
      error: 'Unable to initialize Supabase client.',
    };
  }

  try {
    const [catRes, setRes] = await Promise.all([
      client.from('categories').select('id').limit(1),
      client.from('platform_settings').select('id').limit(1),
    ]);

    const verified: string[] = [];
    if (!catRes.error) verified.push('categories');
    if (!setRes.error) verified.push('platform_settings');

    if (catRes.error || setRes.error) {
      const msg =
        catRes.error?.message ||
        setRes.error?.message ||
        'Required Supabase tables are not ready yet.';
      return {
        configured: true,
        keySource: cfg.keySource,
        schemaReady: false,
        tablesVerified: verified,
        error: msg,
      };
    }

    return {
      configured: true,
      keySource: cfg.keySource,
      schemaReady: true,
      tablesVerified: verified,
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      keySource: cfg.keySource,
      schemaReady: false,
      tablesVerified: [],
      error: err instanceof Error ? err.message : 'Unable to reach Supabase project.',
    };
  }
}

export interface SupabaseAuthResponse<T = unknown> {
  ok: boolean;
  data: T | null;
  error: string | null;
}

const NOT_CONFIGURED_MSG = 'Supabase client credentials are not configured (Demo Mode active).';

export function formatSupabaseAuthError(rawMessage: string | null | undefined, fallback: string): string {
  const msg = String(rawMessage || '').trim();
  if (!msg) return fallback;
  const lower = msg.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Double-check your credentials or reset your password.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Your email address has not been confirmed yet. Check your inbox (or spam folder) or use "Resend confirmation email" below.';
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return 'An account with this email already exists. Try signing in or resetting your password instead.';
  }
  if (lower.includes('password should be at least')) {
    return 'Password is too short. Please choose at least 8 characters.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many auth requests in a short time. Please wait a minute and try again.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Could not reach Supabase Auth. Verify VITE_SUPABASE_URL and your internet connection.';
  }
  return msg;
}

export const supabaseAuth = {
  isReady(): boolean {
    return isSupabaseClientConfigured();
  },

  async signUp(params: {
    email: string;
    password: string;
    displayName: string;
    username: string;
    cityArea: string;
  }): Promise<SupabaseAuthResponse<{ userId: string; needsEmailConfirmation: boolean }>> {
    const client = getSupabaseClient();
    if (!client) return { ok: false, data: null, error: NOT_CONFIGURED_MSG };

    const { data, error } = await client.auth.signUp({
      email: params.email.trim().toLowerCase(),
      password: params.password,
      options: {
        data: {
          display_name: params.displayName.trim(),
          username: params.username.trim().toLowerCase(),
          city_area: params.cityArea.trim(),
        },
      },
    });

    if (error || !data.user) {
      return {
        ok: false,
        data: null,
        error: formatSupabaseAuthError(error?.message, 'Unable to register account.'),
      };
    }

    return {
      ok: true,
      data: {
        userId: data.user.id,
        needsEmailConfirmation: !data.session,
      },
      error: null,
    };
  },

  async signIn(email: string, password: string): Promise<SupabaseAuthResponse<Session>> {
    const client = getSupabaseClient();
    if (!client) return { ok: false, data: null, error: NOT_CONFIGURED_MSG };

    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error || !data.session) {
      return {
        ok: false,
        data: null,
        error: formatSupabaseAuthError(error?.message, 'Invalid credentials.'),
      };
    }

    return { ok: true, data: data.session, error: null };
  },

  async signOut(): Promise<SupabaseAuthResponse<null>> {
    const client = getSupabaseClient();
    if (!client) return { ok: true, data: null, error: null };
    const { error } = await client.auth.signOut();
    return {
      ok: !error,
      data: null,
      error: error ? formatSupabaseAuthError(error.message, 'Sign out failed.') : null,
    };
  },

  async requestPasswordReset(email: string, redirectTo?: string): Promise<SupabaseAuthResponse<null>> {
    const client = getSupabaseClient();
    if (!client) return { ok: false, data: null, error: NOT_CONFIGURED_MSG };

    const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    });
    return {
      ok: !error,
      data: null,
      error: error ? formatSupabaseAuthError(error.message, 'Unable to send reset email.') : null,
    };
  },

  async resendConfirmation(email: string): Promise<SupabaseAuthResponse<null>> {
    const client = getSupabaseClient();
    if (!client) return { ok: false, data: null, error: NOT_CONFIGURED_MSG };

    const { error } = await client.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
    });
    return {
      ok: !error,
      data: null,
      error: error ? formatSupabaseAuthError(error.message, 'Unable to resend confirmation.') : null,
    };
  },

  async updatePassword(newPassword: string): Promise<SupabaseAuthResponse<null>> {
    const client = getSupabaseClient();
    if (!client) return { ok: false, data: null, error: NOT_CONFIGURED_MSG };

    const { error } = await client.auth.updateUser({ password: newPassword });
    return {
      ok: !error,
      data: null,
      error: error ? formatSupabaseAuthError(error.message, 'Password update failed.') : null,
    };
  },

  async getSession(): Promise<Session | null> {
    const client = getSupabaseClient();
    if (!client) return null;
    const { data } = await client.auth.getSession();
    return data.session;
  },

  onAuthStateChange(
    callback: (event: AuthChangeEvent, session: Session | null) => void
  ): () => void {
    const client = getSupabaseClient();
    if (!client) return () => {};
    const { data } = client.auth.onAuthStateChange(callback);
    return () => data.subscription.unsubscribe();
  },
};
