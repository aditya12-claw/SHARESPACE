import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Server-only secret and Supabase admin environment boundary.
 * Never import this file from src/pages, src/components, src/context, or src/lib.
 */

const require = createRequire(import.meta.url);
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const envSecret = String(process.env.SESSION_SECRET || '').trim();
  return envSecret.length >= 16 ? envSecret : EPHEMERAL_FALLBACK_SECRET;
}

function normalizeServerSupabaseUrl(raw: string | undefined): string | null {
  const value = String(raw || '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function isSupabaseSdkInstalled(): boolean {
  try {
    require.resolve('@supabase/supabase-js');
    return true;
  } catch {
    return false;
  }
}

export interface ServerSupabaseReadiness {
  clientKeysConfigured: boolean;
  publicKeyType: 'publishable' | 'anon' | 'none';
  serviceRoleConfigured: boolean;
  sessionSecretConfigured: boolean;
  supabaseSdkInstalled: boolean;
  supabaseAdapterConnected: boolean;
  authProvider: 'local-session' | 'supabase-auth';
  databaseEngine: 'sqlite' | 'supabase-postgres';
  storageEngine: 'local-disk' | 'supabase-storage';
}

export function getServerSupabaseStatus(): ServerSupabaseReadiness {
  const urlValid = Boolean(normalizeServerSupabaseUrl(process.env.VITE_SUPABASE_URL));
  const publishableKey = String(process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
  const anonKey = String(process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const publicKeyType: 'publishable' | 'anon' | 'none' = publishableKey
    ? 'publishable'
    : anonKey
      ? 'anon'
      : 'none';
  const serviceRolePresent = Boolean(String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim());

  return {
    clientKeysConfigured: Boolean(urlValid && (publishableKey || anonKey)),
    publicKeyType,
    serviceRoleConfigured: Boolean(urlValid && serviceRolePresent),
    sessionSecretConfigured: String(process.env.SESSION_SECRET || '').trim().length >= 16,
    supabaseSdkInstalled: isSupabaseSdkInstalled(),
    // Express SQLite server routes remain the local Demo fallback engine
    supabaseAdapterConnected: false,
    authProvider: 'local-session',
    databaseEngine: 'sqlite',
    storageEngine: 'local-disk',
  };
}

let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminKey = '';

/**
 * Server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Returns null when env vars are unset so local SQLite Demo Mode starts cleanly.
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = normalizeServerSupabaseUrl(process.env.VITE_SUPABASE_URL);
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceRoleKey) return null;

  const key = `${url}|${serviceRoleKey}`;
  if (!cachedAdminClient || cachedAdminKey !== key) {
    cachedAdminClient = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    cachedAdminKey = key;
  }
  return cachedAdminClient;
}

/**
 * Creates a per-request Supabase client scoped to an authenticated user's JWT
 * so PostgreSQL Row Level Security policies remain enforced.
 */
export function createSupabaseServerUserClient(accessToken: string): SupabaseClient | null {
  const url = normalizeServerSupabaseUrl(process.env.VITE_SUPABASE_URL);
  const publicKey = String(
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  ).trim();
  if (!url || !publicKey || !accessToken) return null;

  return createClient(url, publicKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Verifies a Supabase Auth access token on the backend.
 * Returns null if Supabase admin credentials are not configured or token is invalid.
 */
export async function verifySupabaseAccessToken(
  accessToken: string
): Promise<{ userId: string; email: string | null } | null> {
  const admin = getSupabaseAdminClient();
  if (!admin || !accessToken) return null;

  const { data, error } = await admin.auth.getUser(accessToken);
  if (error || !data.user) return null;
  return {
    userId: data.user.id,
    email: data.user.email ?? null,
  };
}

export function signSessionToken(rawToken: string): string {
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(rawToken)
    .digest('hex');
  return `${rawToken}.${sig}`;
}

export function extractVerifiedSessionToken(presentedToken: string): string | null {
  const dotIdx = presentedToken.indexOf('.');
  if (dotIdx === -1) {
    // Allow legacy raw tokens during active session rotation only if 64-char hex
    return /^[a-f0-9]{64}$/i.test(presentedToken) ? presentedToken : null;
  }
  const rawToken = presentedToken.slice(0, dotIdx);
  const sig = presentedToken.slice(dotIdx + 1);
  if (!rawToken || !sig) return null;

  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(rawToken)
    .digest('hex');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  return crypto.timingSafeEqual(sigBuf, expBuf) ? rawToken : null;
}
