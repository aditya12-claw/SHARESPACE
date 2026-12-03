import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  createNotification,
  db,
  getPlatformSettings,
  getResourceById,
  getUserReliability,
  getUserTrustSummary,
  hashPassword,
  initializeDatabase,
  isUserAdmin,
  listBookingsForUser,
  listConversationsForUser,
  listMessages,
  listModerationLogs,
  listNotificationsForUser,
  listReports,
  listRequests,
  listResources,
  listReviewsForResource,
  mapUserProfile,
  recordModerationLog,
  verifyPassword,
} from './src/server/db';
import { computeDemandRadar, daysBetweenInclusive, rankResourcesForRequest } from './src/shared/matching';
import {
  canPerformBookingAction,
  hasBookingConflict,
  isWithinAvailabilityWindow,
  normalizeConditionChecklist,
  validateListingSafety,
} from './src/shared/bookingRules';
import { RESOURCE_CATEGORIES } from './src/shared/types';
import type { BookingStatus, ReportCategory, RestrictionLevel, UserProfile } from './src/shared/types';
import {
  createSupabaseServerUserClient,
  extractVerifiedSessionToken,
  getServerSupabaseStatus,
  signSessionToken,
} from './src/server/supabaseAdmin';
import { findSafeMeetupSpotsWithGemini, MapsGroundingError } from './src/server/mapsGrounding';
import { getBackupStatus, startBackupScheduler } from './src/server/backup';
import {
  getEmailDeliveryConfig,
  hashEmailVerificationToken,
  sendEmailVerification,
} from './src/server/emailDelivery';

initializeDatabase();

const SHARESPACE_DATA_DIR = path.resolve(
  process.env.SHARESPACE_DATA_DIR || path.join(process.cwd(), '.data')
);
const UPLOAD_DIR = path.join(SHARESPACE_DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

export const app = express();

function isProductionRuntime(): boolean {
  return (
    String(process.env.NODE_ENV || '').toLowerCase() === 'production' ||
    String(process.env.RAILWAY_ENVIRONMENT || '').toLowerCase() === 'production'
  );
}

function isEmailDeliveryConfigured(): boolean {
  return Boolean(getEmailDeliveryConfig());
}

const emailResendRateMap = new Map<string, { count: number; resetAt: number }>();
function checkEmailResendRateLimit(ip: string, email: string): boolean {
  const now = Date.now();
  const key = crypto.createHash('sha256').update(ip + ':' + email).digest('hex');
  const entry = emailResendRateMap.get(key);
  if (!entry || entry.resetAt <= now) {
    emailResendRateMap.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    if (emailResendRateMap.size > 5_000) {
      for (const [storedKey, value] of emailResendRateMap) {
        if (value.resetAt <= now) emailResendRateMap.delete(storedKey);
      }
    }
    return true;
  }
  if (entry.count >= 3) return false;
  entry.count += 1;
  return true;
}

async function issueProductionEmailVerification(user: {
  id: string;
  email: string;
  displayName: string;
}): Promise<void> {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashEmailVerificationToken(token);
  db.prepare('UPDATE email_verifications SET used = 1 WHERE user_id = ? AND used = 0').run(user.id);
  db.prepare('INSERT INTO email_verifications (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    user.id,
    new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  );
  try {
    await sendEmailVerification({ email: user.email, displayName: user.displayName, token });
  } catch (error) {
    db.prepare('DELETE FROM email_verifications WHERE token = ? AND user_id = ?').run(tokenHash, user.id);
    throw error;
  }
}

app.set('trust proxy', true);

// Razorpay signs the exact raw request body. Register this before express.json().
app.post(
  '/webhooks/razorpay',
  express.raw({ type: 'application/json', limit: '1mb' }),
  (req, res, next) => {
    void handleRazorpayWebhook(req, res).catch(next);
  }
);

app.use(express.json({ limit: '4mb' }));

// Verify Origin/X-Requested-With on cookie-authenticated mutations
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
    const hasXhr = req.headers['x-requested-with'] === 'XMLHttpRequest';
    const hasCookie = Boolean(req.headers.cookie?.includes('sharespace_sid='));
    if (hasCookie && !hasBearer && !hasXhr) {
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      let sameOrigin = false;
      if (origin && host) {
        try {
          sameOrigin = new URL(origin).host === String(host);
        } catch {
          sameOrigin = false;
        }
      }
      if (!sameOrigin) {
        res.status(403).json({ error: 'Cross-site request rejected' });
        return;
      }
    }
  }
  next();
});

// Simple in-memory rate limiter for auth endpoints
const authRateMap = new Map<string, { count: number; resetAt: number }>();
function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = authRateMap.get(ip);
  if (!entry || entry.resetAt < now) {
    authRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 40) return false;
  entry.count += 1;
  return true;
}

const earlyAccessRateMap = new Map<string, { count: number; resetAt: number }>();

function checkEarlyAccessRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = earlyAccessRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    earlyAccessRateMap.set(ip, { count: 1, resetAt: now + 10 * 60_000 });
    if (earlyAccessRateMap.size > 5_000) {
      for (const [key, value] of earlyAccessRateMap) {
        if (value.resetAt <= now) earlyAccessRateMap.delete(key);
      }
    }
    return true;
  }
  if (entry.count >= 5) return false;
  entry.count += 1;
  return true;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = decodeURIComponent(part.slice(idx + 1).trim());
    result[k] = v;
  }
  return result;
}

interface AuthedRequest extends express.Request {
  user?: UserProfile;
  sessionToken?: string;
}

function getUserFromRequest(req: AuthedRequest): UserProfile | null {
  const authHeader = req.headers.authorization;
  let presentedToken = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    presentedToken = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    presentedToken = cookies['sharespace_sid'] || '';
  }
  if (!presentedToken) return null;

  const token = extractVerifiedSessionToken(presentedToken);
  if (!token) return null;

  const session = db
    .prepare(`SELECT user_id, expires_at FROM sessions WHERE token = ?`)
    .get(token) as { user_id: string; expires_at: string } | undefined;

  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(session.user_id) as
    | Record<string, unknown>
    | undefined;
  if (
    !row ||
    Boolean(row.is_suspended) ||
    (isProductionRuntime() && !Boolean(row.is_demo) && !Boolean(row.email_verified))
  ) return null;

  req.sessionToken = token;
  return mapUserProfile(row, isUserAdmin(String(row.id)));
}

function requireAuth(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  const user = getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  const user = getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (user.role !== 'admin' || !isUserAdmin(user.id)) {
    res.status(403).json({ error: 'Administrator privileges required' });
    return;
  }
  req.user = user;
  next();
}

function isHttpsRequest(req: express.Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || xfProto.includes('https');
}

function buildSessionCookieHeader(req: express.Request, value: string, maxAgeSeconds: number): string {
  const securePart = isHttpsRequest(req) ? 'SameSite=None; Secure; Partitioned;' : 'SameSite=Lax;';
  return `sharespace_sid=${encodeURIComponent(value)}; Path=/; HttpOnly; ${securePart} Max-Age=${maxAgeSeconds}`;
}

function createSession(userId: string, req: express.Request, res: express.Response): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const signedToken = signSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    rawToken,
    userId,
    expiresAt
  );
  res.setHeader('Set-Cookie', buildSessionCookieHeader(req, signedToken, 7 * 24 * 3600));
  return signedToken;
}

function isSafeImageUrl(url: string): boolean {
  if (url.startsWith('svg:') || url.startsWith('/src/assets/images/') || url.startsWith('/uploads/')) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// Serve validated user-uploaded images safely
app.get('/uploads/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const resolved = path.resolve(UPLOAD_DIR, safeName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).end();
    return;
  }
  res.sendFile(resolved);
});

// Health & Platform Mode Info (never exposes secret values)
app.get('/api/health', (_req, res) => {
  const status = getServerSupabaseStatus();
  const envStaged = status.clientKeysConfigured;
  res.json({
    ok: true,
    mode: status.supabaseAdapterConnected
      ? 'supabase-live'
      : envStaged
        ? 'demo-sqlite-env-staged'
        : 'demo-sqlite',
    demoModeActive: !status.supabaseAdapterConnected,
    supabaseClientConfigured: status.clientKeysConfigured,
    publicKeyType: status.publicKeyType,
    serviceRoleConfigured: status.serviceRoleConfigured,
    sessionSecretConfigured: status.sessionSecretConfigured,
    supabaseSdkInstalled: status.supabaseSdkInstalled,
    supabaseAdapterConnected: status.supabaseAdapterConnected,
    authProvider: status.authProvider,
    databaseEngine: status.databaseEngine,
    storageEngine: status.storageEngine,
    backups: getBackupStatus(),
    settings: getPlatformSettings(),
    emailDeliveryConfigured: isEmailDeliveryConfigured(),
  });
});


const FEATURED_LISTING_AMOUNT_PAISE = 4900;
const FEATURED_LISTING_DURATION_DAYS = 7;
const FEATURED_LISTING_PLAN = 'featured_listing_7d';

interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

function getRazorpayCredentials(): RazorpayCredentials | null {
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!keyId || !keySecret || !webhookSecret) return null;
  return { keyId, keySecret, webhookSecret };
}

function isFeaturedPaymentsEnabled(): boolean {
  // Razorpay order creation uses a Supabase user-scoped bearer token and RLS-backed
  // resource lookup. Require the public Supabase client configuration as well as all
  // Razorpay secrets; do not treat the local SQLite session as a payment identity.
  return String(process.env.PAYMENTS_ENABLED || '').toLowerCase() === 'true'
    && Boolean(getRazorpayCredentials())
    && getServerSupabaseStatus().clientKeysConfigured;
}

async function fetchRazorpayApi(
  endpoint: string,
  credentials: RazorpayCredentials,
  method: 'GET' | 'POST',
  body?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const authorization = Buffer.from(credentials.keyId + ':' + credentials.keySecret).toString('base64');
  const response = await fetch('https://api.razorpay.com/v1' + endpoint, {
    method,
    headers: {
      Authorization: 'Basic ' + authorization,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let payload: Record<string, unknown> = {};
  if (raw) {
    try {
      payload = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      payload = {};
    }
  }
  if (!response.ok) throw new Error('Payment provider request failed.');
  return payload;
}

async function getSupabasePaymentContext(req: express.Request) {
  const authorization = String(req.headers.authorization || '');
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const accessToken = match?.[1]?.trim() || '';
  if (!accessToken) {
    return { ok: false as const, status: 401, error: 'Sign in with a verified SHARESPACE account first.' };
  }

  const client = createSupabaseServerUserClient(accessToken);
  if (!client) {
    return { ok: false as const, status: 503, error: 'The secure account service is not configured.' };
  }

  const { data, error } = await client.auth.getUser(accessToken);
  if (error || !data.user) {
    return { ok: false as const, status: 401, error: 'Your session is invalid or expired. Please sign in again.' };
  }
  if (!data.user.email_confirmed_at) {
    return { ok: false as const, status: 403, error: 'Verify your email before purchasing a listing boost.' };
  }

  const { data: profile, error: profileError } = await client
    .from('profiles')
    .select('is_suspended, restriction_level')
    .eq('id', data.user.id)
    .maybeSingle();
  if (profileError || !profile) {
    return { ok: false as const, status: 403, error: 'Your member profile is not ready for purchases.' };
  }
  if (profile.is_suspended || ['restricted', 'suspended'].includes(String(profile.restriction_level))) {
    return { ok: false as const, status: 403, error: 'This account is currently restricted from purchases.' };
  }

  return { ok: true as const, client, user: data.user };
}

function grantPaidListingEntitlement(
  localOrderId: string,
  paymentId: string,
  webhookEvent?: { id: string; type: string }
): { expiresAt: string; alreadyPaid: boolean } {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (webhookEvent) {
      const seen = db.prepare('SELECT event_id FROM payment_webhook_events WHERE event_id = ?')
        .get(webhookEvent.id);
      if (seen) {
        const prior = db.prepare('SELECT expires_at FROM paid_listing_entitlements WHERE order_id = ?')
          .get(localOrderId) as { expires_at: string } | undefined;
        db.exec('COMMIT');
        return { expiresAt: prior?.expires_at || '', alreadyPaid: true };
      }
    }

    const order = db.prepare('SELECT * FROM payment_orders WHERE id = ?')
      .get(localOrderId) as Record<string, unknown> | undefined;
    if (!order) throw new Error('Payment order not found.');
    if (Number(order.amount_paise) !== FEATURED_LISTING_AMOUNT_PAISE || order.currency !== 'INR') {
      throw new Error('Payment order amount or currency does not match.');
    }

    if (order.status === 'paid') {
      if (String(order.razorpay_payment_id || '') !== paymentId) {
        throw new Error('This order has already been paid with another payment.');
      }
      if (webhookEvent) {
        db.prepare('INSERT OR IGNORE INTO payment_webhook_events (event_id, event_type) VALUES (?, ?)')
          .run(webhookEvent.id, webhookEvent.type);
      }
      const prior = db.prepare('SELECT expires_at FROM paid_listing_entitlements WHERE order_id = ?')
        .get(localOrderId) as { expires_at: string } | undefined;
      db.exec('COMMIT');
      return { expiresAt: prior?.expires_at || '', alreadyPaid: true };
    }
    if (order.status !== 'created') throw new Error('This payment order is no longer active.');

    const existing = db.prepare(
      "SELECT expires_at FROM paid_listing_entitlements WHERE resource_id = ? AND status = 'active'"
    ).get(String(order.resource_id)) as { expires_at: string } | undefined;
    const oldExpiry = existing ? Date.parse(existing.expires_at) : 0;
    const nextStart = Math.max(Date.now(), Number.isFinite(oldExpiry) ? oldExpiry : 0);
    const startsAt = new Date(nextStart).toISOString();
    const expiresAt = new Date(nextStart + FEATURED_LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const updated = db.prepare(
      "UPDATE payment_orders SET status = 'paid', razorpay_payment_id = ?, paid_at = datetime('now') WHERE id = ? AND status = 'created'"
    ).run(paymentId, localOrderId);
    if (Number(updated.changes) !== 1) throw new Error('Payment order state changed. Please retry.');

    db.prepare(
      "INSERT INTO paid_listing_entitlements (id, resource_id, user_id, order_id, starts_at, expires_at, status) " +
      "VALUES (?, ?, ?, ?, ?, ?, 'active') " +
      "ON CONFLICT(resource_id) DO UPDATE SET user_id = excluded.user_id, order_id = excluded.order_id, " +
      "starts_at = excluded.starts_at, expires_at = excluded.expires_at, status = 'active'"
    ).run(
      'feature-' + crypto.randomUUID(),
      String(order.resource_id),
      String(order.user_id),
      localOrderId,
      startsAt,
      expiresAt
    );

    if (webhookEvent) {
      db.prepare('INSERT OR IGNORE INTO payment_webhook_events (event_id, event_type) VALUES (?, ?)')
        .run(webhookEvent.id, webhookEvent.type);
    }
    db.exec('COMMIT');
    return { expiresAt, alreadyPaid: false };
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // The transaction may already have rolled back.
    }
    throw error;
  }
}

async function handleRazorpayWebhook(req: express.Request, res: express.Response): Promise<void> {
  const credentials = getRazorpayCredentials();
  if (!credentials) {
    res.status(503).json({ error: 'Payment webhooks are not configured.' });
    return;
  }
  if (!Buffer.isBuffer(req.body)) {
    res.status(400).json({ error: 'Expected a raw JSON webhook body.' });
    return;
  }

  const signature = String(req.headers['x-razorpay-signature'] || '');
  const expected = crypto.createHmac('sha256', credentials.webhookSecret).update(req.body).digest('hex');
  const receivedBytes = Buffer.from(signature, 'hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  if (!signature || receivedBytes.length !== expectedBytes.length || !crypto.timingSafeEqual(receivedBytes, expectedBytes)) {
    res.status(400).json({ error: 'Invalid webhook signature.' });
    return;
  }

  let event: Record<string, any>;
  try {
    event = JSON.parse(req.body.toString('utf8')) as Record<string, any>;
  } catch {
    res.status(400).json({ error: 'Invalid webhook JSON.' });
    return;
  }

  const eventType = String(event.event || '');
  const eventId = String(req.headers['x-razorpay-event-id'] || '').trim()
    || crypto.createHash('sha256').update(req.body).digest('hex');

  if (eventType !== 'payment.captured') {
    res.status(200).json({ ok: true, ignored: true });
    return;
  }

  const payment = event.payload?.payment?.entity;
  const providerOrderId = String(payment?.order_id || '');
  const paymentId = String(payment?.id || '');
  if (!providerOrderId || !paymentId || payment?.status !== 'captured'
      || Number(payment?.amount) !== FEATURED_LISTING_AMOUNT_PAISE
      || String(payment?.currency) !== 'INR') {
    res.status(400).json({ error: 'Webhook payment details are invalid.' });
    return;
  }

  const order = db.prepare('SELECT id FROM payment_orders WHERE razorpay_order_id = ?')
    .get(providerOrderId) as { id: string } | undefined;
  if (!order) {
    res.status(200).json({ ok: true, ignored: true });
    return;
  }

  try {
    grantPaidListingEntitlement(order.id, paymentId, { id: eventId, type: eventType });
    res.status(200).json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Payment event could not be processed. Please retry.' });
  }
}

app.get('/api/payments/config', (_req, res) => {
  const enabled = isFeaturedPaymentsEnabled();
  res.json({
    enabled,
    amount: FEATURED_LISTING_AMOUNT_PAISE,
    currency: 'INR',
    durationDays: FEATURED_LISTING_DURATION_DAYS,
    ...(enabled ? { keyId: getRazorpayCredentials()!.keyId } : {}),
  });
});

app.get('/api/payments/featured-listings', (_req, res) => {
  const rows = db.prepare(
    "SELECT DISTINCT resource_id FROM paid_listing_entitlements WHERE status = 'active' AND julianday(expires_at) > julianday('now')"
  ).all() as { resource_id: string }[];
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({ resourceIds: rows.map((row) => row.resource_id) });
});

app.post('/api/payments/razorpay/order', async (req, res) => {
  if (!isFeaturedPaymentsEnabled()) {
    res.status(503).json({ error: 'Featured listing payments are not open yet.' });
    return;
  }
  if (!checkAuthRateLimit(req.ip || 'unknown')) {
    res.status(429).json({ error: 'Too many payment attempts. Please try again shortly.' });
    return;
  }
  const parsed = z.object({ resourceId: z.string().min(8).max(80) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A valid resource listing is required.' });
    return;
  }

  try {
    const auth = await getSupabasePaymentContext(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const { data: resource, error: resourceError } = await auth.client
      .from('resources')
      .select('id, owner_id, status, is_demo')
      .eq('id', parsed.data.resourceId)
      .eq('owner_id', auth.user.id)
      .maybeSingle();
    if (resourceError || !resource || resource.status !== 'active' || resource.is_demo) {
      res.status(404).json({ error: 'Only your own active, real listings can be featured.' });
      return;
    }

    const credentials = getRazorpayCredentials()!;
    const localOrderId = crypto.randomUUID();
    const receipt = 'ss_' + localOrderId.replace(/-/g, '').slice(0, 24);
    const providerOrder = await fetchRazorpayApi('/orders', credentials, 'POST', {
      amount: FEATURED_LISTING_AMOUNT_PAISE,
      currency: 'INR',
      receipt,
      notes: {
        product: FEATURED_LISTING_PLAN,
        resource_id: String(resource.id),
        member_id: auth.user.id,
      },
    });
    if (typeof providerOrder.id !== 'string'
        || Number(providerOrder.amount) !== FEATURED_LISTING_AMOUNT_PAISE
        || String(providerOrder.currency) !== 'INR') {
      throw new Error('The payment provider returned an invalid order.');
    }

    db.prepare(
      "INSERT INTO payment_orders (id, user_id, resource_id, razorpay_order_id, amount_paise, currency, plan, status) " +
      "VALUES (?, ?, ?, ?, ?, 'INR', ?, 'created')"
    ).run(
      localOrderId,
      auth.user.id,
      String(resource.id),
      providerOrder.id,
      FEATURED_LISTING_AMOUNT_PAISE,
      FEATURED_LISTING_PLAN
    );

    res.status(201).json({
      id: providerOrder.id,
      amount: FEATURED_LISTING_AMOUNT_PAISE,
      currency: 'INR',
      keyId: credentials.keyId,
      name: 'SHARESPACE',
      description: '7-day Featured Listing: ' + String(resource.id),
    });
  } catch (error) {
    console.error('Featured listing order creation failed:', error instanceof Error ? error.message : 'unknown error');
    res.status(502).json({ error: 'Unable to start checkout right now. Please try again later.' });
  }
});

app.post('/api/payments/razorpay/verify', async (req, res) => {
  if (!isFeaturedPaymentsEnabled()) {
    res.status(503).json({ error: 'Featured listing payments are not open yet.' });
    return;
  }
  const parsed = z.object({
    resourceId: z.string().min(8).max(80),
    razorpay_order_id: z.string().min(8).max(100),
    razorpay_payment_id: z.string().min(8).max(100),
    razorpay_signature: z.string().min(32).max(256),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Payment verification details are incomplete.' });
    return;
  }

  try {
    const auth = await getSupabasePaymentContext(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const { data: resource } = await auth.client
      .from('resources')
      .select('id, owner_id, status, is_demo')
      .eq('id', parsed.data.resourceId)
      .eq('owner_id', auth.user.id)
      .maybeSingle();
    if (!resource || resource.status !== 'active' || resource.is_demo) {
      res.status(404).json({ error: 'The listing is not eligible for a feature boost.' });
      return;
    }

    const localOrder = db.prepare(
      'SELECT * FROM payment_orders WHERE razorpay_order_id = ? AND resource_id = ? AND user_id = ?'
    ).get(parsed.data.razorpay_order_id, parsed.data.resourceId, auth.user.id) as
      | Record<string, unknown>
      | undefined;
    if (!localOrder) {
      res.status(404).json({ error: 'The payment order could not be found.' });
      return;
    }
    if (Number(localOrder.amount_paise) !== FEATURED_LISTING_AMOUNT_PAISE
        || localOrder.currency !== 'INR'
        || localOrder.plan !== FEATURED_LISTING_PLAN) {
      res.status(400).json({ error: 'The payment order amount does not match this feature.' });
      return;
    }

    const credentials = getRazorpayCredentials()!;
    const expectedSignature = crypto.createHmac('sha256', credentials.keySecret)
      .update(parsed.data.razorpay_order_id + '|' + parsed.data.razorpay_payment_id)
      .digest('hex');
    const receivedBytes = Buffer.from(parsed.data.razorpay_signature, 'hex');
    const expectedBytes = Buffer.from(expectedSignature, 'hex');
    if (receivedBytes.length !== expectedBytes.length
        || !crypto.timingSafeEqual(receivedBytes, expectedBytes)) {
      res.status(400).json({ error: 'Payment signature verification failed.' });
      return;
    }

    const [payment, providerOrder] = await Promise.all([
      fetchRazorpayApi('/payments/' + encodeURIComponent(parsed.data.razorpay_payment_id), credentials, 'GET'),
      fetchRazorpayApi('/orders/' + encodeURIComponent(parsed.data.razorpay_order_id), credentials, 'GET'),
    ]);
    if (
      payment.status !== 'captured' ||
      String(payment.order_id) !== parsed.data.razorpay_order_id ||
      Number(payment.amount) !== FEATURED_LISTING_AMOUNT_PAISE ||
      String(payment.currency) !== 'INR' ||
      providerOrder.status !== 'paid'
    ) {
      res.status(409).json({ error: 'Payment has not been captured yet. No listing boost was applied.' });
      return;
    }

    const entitlement = grantPaidListingEntitlement(String(localOrder.id), parsed.data.razorpay_payment_id);
    res.json({
      ok: true,
      alreadyPaid: entitlement.alreadyPaid,
      expiresAt: entitlement.expiresAt,
      resourceId: parsed.data.resourceId,
    });
  } catch (error) {
    console.error('Featured listing payment verification failed:', error instanceof Error ? error.message : 'unknown error');
    res.status(502).json({ error: 'We could not verify the payment yet. Please contact support before paying again.' });
  }
});

// ---------- AUTH ROUTES ----------

const earlyAccessSignupSchema = z.object({
  email: z.string().trim().email().max(254),
  cityArea: z.string().trim().min(2).max(80),
  interest: z.enum(['borrow', 'lend', 'both', 'institution']),
  consentGiven: z.literal(true),
  website: z.string().max(200).optional(),
});

app.post('/api/early-access', (req, res) => {
  const parsed = earlyAccessSignupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email, city or campus area, interest and consent.' });
    return;
  }

  // Honeypot submissions receive a neutral success response but are never stored.
  if (parsed.data.website?.trim()) {
    res.status(200).json({ ok: true, alreadyOnList: false });
    return;
  }

  if (!checkEarlyAccessRateLimit(req.ip || 'unknown')) {
    res.status(429).json({ error: 'Too many early-access attempts. Please try again later.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const result = db.prepare(
    `INSERT OR IGNORE INTO early_access_signups
      (id, email, city_area, interest, consented_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    `early-${crypto.randomUUID()}`,
    email,
    parsed.data.cityArea,
    parsed.data.interest,
    new Date().toISOString()
  );

  res.status(200).json({ ok: true, alreadyOnList: result.changes === 0 });
});

const signupSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
  displayName: z.string().min(2).max(60),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/),
  cityArea: z.string().min(2).max(80),
});

app.post('/api/auth/signup', async (req, res) => {
  if (isProductionRuntime() && (
    String(process.env.VITE_PUBLIC_SIGNUP_ENABLED || '').toLowerCase() !== 'true' ||
    String(process.env.VITE_AUTH_EMAIL_ENABLED || '').toLowerCase() !== 'true' ||
    !isEmailDeliveryConfigured()
  )) {
    res.status(503).json({
      error: 'Public registration is paused until verified email delivery is configured and enabled.',
    });
    return;
  }
  if (!checkAuthRateLimit(req.ip || 'unknown')) {
    res.status(429).json({ error: 'Too many requests. Please wait a minute.' });
    return;
  }
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup input' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const username = parsed.data.username.trim().toLowerCase();

  const existing = db
    .prepare('SELECT id FROM profiles WHERE email = ? OR username = ?')
    .get(email, username);
  if (existing) {
    res.status(409).json({ error: 'An account with this email or username already exists.' });
    return;
  }

  const id = `user-${crypto.randomUUID()}`;
  const passHash = hashPassword(parsed.data.password);

  db.prepare(
    `INSERT INTO profiles (id, email, username, display_name, password_hash, city_area, email_verified, identity_verified, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0)`
  ).run(id, email, username, parsed.data.displayName.trim(), passHash, parsed.data.cityArea.trim());

  if (isProductionRuntime()) {
    try {
      await issueProductionEmailVerification({
        id,
        email,
        displayName: parsed.data.displayName.trim(),
      });
    } catch {
      // Do not leave an account that cannot complete its required verification.
      db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
      res.status(503).json({ error: 'Verification email could not be sent. Please try again later.' });
      return;
    }

    createNotification({
      userId: id,
      type: 'moderation',
      title: 'Welcome to SHARESPACE',
      body: 'Check your inbox for a one-time email verification link before signing in.',
      linkView: 'settings',
    });
    res.status(201).json({
      ok: true,
      requiresEmailVerification: true,
      message: 'Check your inbox for a verification link before signing in.',
    });
    return;
  }

  // Local development retains the clearly labeled preview-token workflow.
  const verifyToken = crypto.randomBytes(16).toString('hex');
  db.prepare(
    `INSERT INTO email_verifications (token, user_id, expires_at) VALUES (?, ?, ?)`
  ).run(verifyToken, id, new Date(Date.now() + 24 * 3600 * 1000).toISOString());

  createNotification({
    userId: id,
    type: 'moderation',
    title: 'Welcome to SHARESPACE',
    body: 'Complete your email verification in Profile Settings to unlock verification status.',
    linkView: 'settings',
  });

  const token = createSession(id, req, res);
  const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({
    token,
    user: mapUserProfile(row, false),
    emailVerificationPreviewToken: verifyToken,
  });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', (req, res) => {
  if (!checkAuthRateLimit(req.ip || 'unknown')) {
    res.status(429).json({ error: 'Too many login attempts. Please wait.' });
    return;
  }
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const row = db.prepare('SELECT * FROM profiles WHERE email = ?').get(email) as
    | Record<string, unknown>
    | undefined;

  if (!row || !verifyPassword(parsed.data.password, String(row.password_hash))) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (Boolean(row.is_suspended)) {
    res.status(403).json({ error: 'This account is currently suspended.' });
    return;
  }
  if (isProductionRuntime() && !Boolean(row.is_demo) && !Boolean(row.email_verified)) {
    res.status(403).json({ error: 'Please verify your email before signing in.' });
    return;
  }

  const token = createSession(String(row.id), req, res);
  res.json({
    token,
    user: mapUserProfile(row, isUserAdmin(String(row.id))),
  });
});

app.post('/api/auth/resend-verification', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const genericResponse = {
    ok: true,
    message: 'If an unverified account matches that address, a verification email will be sent.',
  };
  if (!email || email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
    res.json(genericResponse);
    return;
  }
  if (!checkAuthRateLimit(req.ip || 'unknown') || !checkEmailResendRateLimit(req.ip || 'unknown', email)) {
    res.status(429).json({ error: 'Too many resend attempts. Please try again later.' });
    return;
  }
  if (!isEmailDeliveryConfigured()) {
    res.status(503).json({ error: 'Email delivery is not configured yet.' });
    return;
  }
  const row = db.prepare(
    'SELECT id, email, display_name, email_verified, is_demo FROM profiles WHERE email = ?'
  ).get(email) as {
    id: string; email: string; display_name: string; email_verified: number; is_demo: number;
  } | undefined;
  if (row && !Boolean(row.email_verified) && !Boolean(row.is_demo)) {
    try {
      await issueProductionEmailVerification({
        id: row.id,
        email: row.email,
        displayName: row.display_name,
      });
    } catch {
      // Keep the response neutral to avoid leaking whether an account exists.
      console.warn('SHARESPACE verification email delivery failed.');
    }
  }
  res.json(genericResponse);
});

app.post('/api/auth/demo-login', (req, res) => {
  if (isProductionRuntime()) {
    res.status(403).json({ error: 'Demo login is disabled.' });
    return;
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const row = db
    .prepare('SELECT * FROM profiles WHERE email = ? AND is_demo = 1')
    .get(email) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Demo account not found.' });
    return;
  }
  const token = createSession(String(row.id), req, res);
  res.json({
    token,
    user: mapUserProfile(row, isUserAdmin(String(row.id))),
  });
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  const user = getUserFromRequest(req);
  if (user && req.sessionToken) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
  }
  res.setHeader('Set-Cookie', buildSessionCookieHeader(req, '', 0));
  res.json({ ok: true });
});

app.get('/api/auth/me', (req: AuthedRequest, res) => {
  const user = getUserFromRequest(req);
  if (!user) {
    res.json({ user: null });
    return;
  }
  res.json({
    user,
    reliability: getUserReliability(user.id),
  });
});

app.post('/api/auth/forgot-password', (req, res) => {
  if (isProductionRuntime()) {
    res.status(503).json({ error: 'Password-reset email delivery is not configured for production yet.' });
    return;
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const row = db.prepare('SELECT id FROM profiles WHERE email = ?').get(email) as
    | { id: string }
    | undefined;
  let previewResetToken: string | undefined;
  if (row) {
    previewResetToken = crypto.randomBytes(16).toString('hex');
    db.prepare(
      'INSERT INTO password_resets (token, user_id, expires_at) VALUES (?, ?, ?)'
    ).run(previewResetToken, row.id, new Date(Date.now() + 3600 * 1000).toISOString());
  }
  res.json({
    ok: true,
    message: 'If an account matches that email, reset instructions have been generated.',
    demoResetToken: previewResetToken,
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  if (isProductionRuntime()) {
    res.status(503).json({ error: 'Local demo password resets are disabled in production.' });
    return;
  }
  const schema = z.object({
    token: z.string().min(8),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid token and password (8+ chars) required.' });
    return;
  }
  const reset = db
    .prepare('SELECT * FROM password_resets WHERE token = ? AND used = 0')
    .get(parsed.data.token) as { user_id: string; expires_at: string } | undefined;
  if (!reset || new Date(reset.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Reset token is invalid or expired.' });
    return;
  }
  db.prepare('UPDATE profiles SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?').run(
    hashPassword(parsed.data.newPassword),
    reset.user_id
  );
  db.prepare('UPDATE password_resets SET used = 1 WHERE token = ?').run(parsed.data.token);
  res.json({ ok: true });
});

app.get('/api/auth/verify-email', (req, res) => {
  const token = String(req.query.token || '').trim();
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");

  const renderResult = (success: boolean) => {
    const heading = success ? 'Email verified' : 'Verification link invalid or expired';
    const message = success
      ? 'Your SHARESPACE email is confirmed. You can now sign in.'
      : 'This verification link is invalid, expired, or has already been used. Request a fresh link from the sign-in page.';
    const color = success ? '#15803d' : '#b45309';
    res.status(success ? 200 : 400).type('html').send(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + heading + ' · SHARESPACE</title>' +
      '<body style="margin:0;background:#0b1020;color:#f8fafc;font-family:Arial,sans-serif;display:grid;min-height:100vh;place-items:center"><main style="max-width:480px;margin:24px;padding:32px;border:1px solid #334155;border-radius:18px;background:#111827"><h1 style="color:' + color + '">' + heading + '</h1><p style="line-height:1.6;color:#cbd5e1">' + message + '</p><a href="/" style="display:inline-block;margin-top:12px;padding:11px 16px;border-radius:8px;background:#6d4aff;color:white;text-decoration:none">Open SHARESPACE</a></main></body></html>'
    );
  };

  if (!token || token.length < 20 || token.length > 512) {
    renderResult(false);
    return;
  }
  let tokenHash: string;
  try {
    tokenHash = hashEmailVerificationToken(token);
  } catch {
    renderResult(false);
    return;
  }
  try {
    db.exec('BEGIN IMMEDIATE');
    const now = new Date().toISOString();
    const record = db.prepare(
      'SELECT user_id FROM email_verifications WHERE token = ? AND used = 0 AND expires_at > ?'
    ).get(tokenHash, now) as { user_id: string } | undefined;
    if (!record) {
      db.exec('ROLLBACK');
      renderResult(false);
      return;
    }
    const consumed = db.prepare(
      'UPDATE email_verifications SET used = 1 WHERE token = ? AND user_id = ? AND used = 0 AND expires_at > ?'
    ).run(tokenHash, record.user_id, now);
    if (Number(consumed.changes) !== 1) {
      db.exec('ROLLBACK');
      renderResult(false);
      return;
    }
    db.prepare("UPDATE profiles SET email_verified = 1, updated_at = datetime('now') WHERE id = ?").run(record.user_id);
    db.prepare(
      `INSERT INTO verification_records (id, user_id, verification_type, status, verified_at)
       VALUES (?, ?, 'email', 'verified', datetime('now'))`
    ).run('ver-' + crypto.randomUUID(), record.user_id);
    db.exec('COMMIT');
    renderResult(true);
  } catch {
    try { db.exec('ROLLBACK'); } catch { /* transaction already ended */ }
    renderResult(false);
  }
});

app.post('/api/auth/verify-email', requireAuth, (req: AuthedRequest, res) => {
  if (isProductionRuntime()) {
    res.status(503).json({ error: 'Local preview email tokens are disabled in production.' });
    return;
  }
  const token = String(req.body?.token || '').trim();
  const user = req.user!;
  if (token) {
    const record = db
      .prepare('SELECT * FROM email_verifications WHERE token = ? AND user_id = ? AND used = 0')
      .get(token, user.id) as { expires_at: string } | undefined;
    if (!record || new Date(record.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Verification token is invalid or expired.' });
      return;
    }
    db.prepare('UPDATE email_verifications SET used = 1 WHERE token = ?').run(token);
    db.prepare('UPDATE profiles SET email_verified = 1 WHERE id = ?').run(user.id);
    db.prepare(
      `INSERT INTO verification_records (id, user_id, verification_type, status, verified_at)
       VALUES (?, ?, 'email', 'verified', datetime('now'))`
    ).run(`ver-${crypto.randomUUID()}`, user.id);
    res.json({ ok: true, emailVerified: true });
    return;
  }
  // Generate fresh verification token if none supplied
  const newToken = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO email_verifications (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    newToken,
    user.id,
    new Date(Date.now() + 24 * 3600 * 1000).toISOString()
  );
  res.json({ ok: true, demoVerificationToken: newToken });
});

app.post('/api/auth/verify-phone', requireAuth, (req: AuthedRequest, res) => {
  if (isProductionRuntime()) {
    res.status(503).json({ error: 'Phone verification is not available until a production SMS provider is configured.' });
    return;
  }
  const user = req.user!;
  const code = String(req.body?.code || '').trim();
  const rawPhone = String(req.body?.phone || '').replace(/\D/g, '');

  if (code) {
    const record = db
      .prepare('SELECT * FROM phone_verifications WHERE token = ? AND user_id = ? AND used = 0')
      .get(code, user.id) as { phone_last4: string; expires_at: string } | undefined;
    if (!record || new Date(record.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Phone verification code is invalid or expired.' });
      return;
    }
    db.prepare('UPDATE phone_verifications SET used = 1 WHERE token = ? AND user_id = ?').run(
      code,
      user.id
    );
    db.prepare('UPDATE profiles SET phone_verified = 1, phone_last4 = ? WHERE id = ?').run(
      record.phone_last4,
      user.id
    );
    res.json({ ok: true, phoneVerified: true, phoneLast4: record.phone_last4 });
    return;
  }

  if (rawPhone.length < 7 || rawPhone.length > 15) {
    res.status(400).json({ error: 'Enter a valid phone number (7–15 digits) to generate a demo SMS code.' });
    return;
  }

  const last4 = rawPhone.slice(-4);
  const demoCode = String(crypto.randomInt(100000, 999999));
  db.prepare(
    'INSERT OR REPLACE INTO phone_verifications (token, user_id, phone_last4, expires_at, used) VALUES (?, ?, ?, ?, 0)'
  ).run(demoCode, user.id, last4, new Date(Date.now() + 15 * 60 * 1000).toISOString());

  res.json({
    ok: true,
    demoPhoneCode: demoCode,
    phoneLast4: last4,
  });
});

// ---------- PROFILE ROUTES ----------

app.get('/api/profiles/:id', (req: AuthedRequest, res) => {
  const viewer = getUserFromRequest(req);
  const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  const profile = mapUserProfile(row, isUserAdmin(String(row.id)));
  const isOwnerOrAdmin = viewer?.id === profile.id || viewer?.role === 'admin';
  if (Boolean(row.is_suspended) && !isOwnerOrAdmin) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  const reviews = db
    .prepare(
      `SELECT rev.*, p.display_name as reviewer_name, res.title as resource_title
       FROM reviews rev
       JOIN profiles p ON p.id = rev.reviewer_id
       JOIN resources res ON res.id = rev.resource_id
       WHERE rev.reviewee_id = ?
       ORDER BY rev.created_at DESC`
    )
    .all(profile.id) as Record<string, unknown>[];

  res.json({
    profile: {
      id: profile.id,
      username: profile.username,
      displayName: profile.displayName,
      bio: profile.bio,
      cityArea: profile.cityArea,
      avatarUrl: profile.avatarUrl,
      preferredCategories: profile.preferredCategories,
      emailVerified: profile.emailVerified,
      phoneVerified: profile.phoneVerified,
      phoneLast4: isOwnerOrAdmin ? profile.phoneLast4 : null,
      identityVerified: profile.identityVerified,
      restrictionLevel: profile.restrictionLevel,
      isDemo: profile.isDemo,
      createdAt: profile.createdAt,
    },
    reliability: getUserReliability(profile.id),
    trustSummary: getUserTrustSummary(profile.id),
    listings: listResources({ ownerId: profile.id }),
    reviews: reviews.map((r) => ({
      id: String(r.id),
      bookingId: String(r.booking_id),
      resourceId: String(r.resource_id),
      resourceTitle: String(r.resource_title),
      reviewerId: String(r.reviewer_id),
      reviewerName: String(r.reviewer_name),
      revieweeId: String(r.reviewee_id),
      rating: Number(r.rating),
      comment: String(r.comment),
      ownerResponse: r.owner_response ? String(r.owner_response) : null,
      isReported: Boolean(r.is_reported),
      createdAt: String(r.created_at),
    })),
  });
});

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    displayName: z.string().min(2).max(60),
    username: z
      .string()
      .min(3)
      .max(30)
      .regex(/^[a-zA-Z0-9_]+$/),
    bio: z.string().max(400),
    cityArea: z.string().min(2).max(80),
    preferredCategories: z.array(z.enum(RESOURCE_CATEGORIES)).max(14),
    avatarUrl: z.string().nullable().optional(),
    showActivityPublicly: z.boolean().optional(),
    allowRequestAlerts: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    return;
  }

  const user = req.user!;
  const usernameLower = parsed.data.username.trim().toLowerCase();
  const conflict = db
    .prepare('SELECT id FROM profiles WHERE username = ? AND id <> ?')
    .get(usernameLower, user.id);
  if (conflict) {
    res.status(409).json({ error: 'Username is already taken.' });
    return;
  }

  if (parsed.data.avatarUrl && !isSafeImageUrl(parsed.data.avatarUrl)) {
    res.status(400).json({ error: 'Invalid avatar URL scheme.' });
    return;
  }

  db.prepare(
    `UPDATE profiles
     SET display_name = ?, username = ?, bio = ?, city_area = ?, preferred_categories = ?,
         avatar_url = ?, show_activity_publicly = ?, allow_request_alerts = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    parsed.data.displayName.trim(),
    usernameLower,
    parsed.data.bio.trim(),
    parsed.data.cityArea.trim(),
    JSON.stringify(parsed.data.preferredCategories),
    parsed.data.avatarUrl ?? user.avatarUrl,
    parsed.data.showActivityPublicly ?? user.showActivityPublicly ? 1 : 0,
    parsed.data.allowRequestAlerts ?? user.allowRequestAlerts ? 1 : 0,
    user.id
  );

  const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(user.id) as Record<
    string,
    unknown
  >;
  res.json({ user: mapUserProfile(row, user.role === 'admin') });
});

// ---------- IMAGE UPLOAD ROUTE (Magic Byte Validated) ----------

app.post('/api/uploads', requireAuth, (req, res) => {
  const schema = z.object({
    dataUrl: z.string().min(30).max(3_200_000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid image payload or file exceeds 2MB limit.' });
    return;
  }

  const match = parsed.data.dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are permitted.' });
    return;
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: 'Image size must be under 2MB.' });
    return;
  }

  // Magic-byte verification
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  let ext = '';
  if (isJpeg) ext = 'jpg';
  else if (isPng) ext = 'png';
  else if (isWebp) ext = 'webp';
  else {
    res.status(400).json({ error: 'File contents do not match a valid JPEG, PNG, or WebP image.' });
    return;
  }

  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(UPLOAD_DIR, filename);
  if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid path' });
    return;
  }
  fs.writeFileSync(targetPath, buffer);
  res.status(201).json({ url: `/uploads/${filename}` });
});

// ---------- RESOURCES ROUTES ----------

app.get('/api/resources', (req: AuthedRequest, res) => {
  const user = getUserFromRequest(req);
  const includeMine = req.query.mine === '1' && user;
  let listings = listResources({
    includeAllStatuses: Boolean(includeMine),
    ownerId: includeMine ? user!.id : undefined,
  });

  if (user && !includeMine) {
    const blocked = (
      db
        .prepare(
          'SELECT blocked_id as id FROM user_blocks WHERE blocker_id = ? UNION SELECT blocker_id as id FROM user_blocks WHERE blocked_id = ?'
        )
        .all(user.id, user.id) as { id: string }[]
    ).map((b) => b.id);
    if (blocked.length) {
      const blockedSet = new Set(blocked);
      listings = listings.filter((l) => !blockedSet.has(l.ownerId));
    }
  }

  res.json({ resources: listings });
});

app.get('/api/resources/:id', (req: AuthedRequest, res) => {
  const viewer = getUserFromRequest(req);
  const item = getResourceById(req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Resource not found' });
    return;
  }
  if (item.status === 'removed' && viewer?.id !== item.ownerId && viewer?.role !== 'admin') {
    res.status(404).json({ error: 'Resource not found' });
    return;
  }
  db.prepare('UPDATE resources SET view_count = view_count + 1 WHERE id = ?').run(item.id);
  const reviews = listReviewsForResource(item.id);
  const bookings = db
    .prepare(
      `SELECT start_date, end_date, status FROM bookings
       WHERE resource_id = ? AND status IN ('Accepted', 'Handover Pending', 'Active', 'Return Pending')`
    )
    .all(item.id);

  res.json({
    resource: { ...item, viewCount: item.viewCount + 1 },
    reviews,
    bookedRanges: bookings,
  });
});

const resourceSchema = z.object({
  title: z.string().min(3).max(120),
  description: z.string().min(10).max(2000),
  category: z.enum(RESOURCE_CATEGORIES),
  generalLocation: z.string().min(2).max(100),
  isFree: z.boolean(),
  pricePerDay: z.number().min(0).max(5000),
  depositAmount: z.number().min(0).max(10000),
  minDurationDays: z.number().int().min(1).max(60),
  maxDurationDays: z.number().int().min(1).max(180),
  condition: z.enum(['New', 'Like New', 'Good', 'Fair']),
  rules: z.string().max(1000).default(''),
  handoverDetails: z.string().max(400).default(''),
  availableFrom: z.string().min(8),
  availableTo: z.string().min(8),
  blockedDates: z.array(z.string()).default([]),
  images: z.array(z.string()).min(1).max(5),
});

app.post('/api/resources', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.restrictionLevel === 'restricted' || req.user!.restrictionLevel === 'suspended') {
    res.status(403).json({
      error: 'Your account currently has a posting restriction applied by moderation.',
    });
    return;
  }
  const parsed = resourceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid resource fields' });
    return;
  }
  const data = parsed.data;
  if (data.availableTo < data.availableFrom) {
    res.status(400).json({ error: '"Available To" date must be on or after "Available From".' });
    return;
  }
  if (data.maxDurationDays < data.minDurationDays) {
    res.status(400).json({ error: 'Max duration must be >= minimum duration.' });
    return;
  }
  const normalizedBlockedDates = data.blockedDates
    .map((d) => d.trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

  const safety = validateListingSafety(data.title, data.description, data.rules);
  if (!safety.safe) {
    res.status(400).json({
      error: `Prohibited or unsafe item detected ("${safety.flaggedTerm}"). This item cannot be listed on SHARESPACE.`,
    });
    return;
  }

  for (const img of data.images) {
    if (!isSafeImageUrl(img)) {
      res.status(400).json({ error: 'One or more image URLs are invalid.' });
      return;
    }
  }

  const id = `res-${crypto.randomUUID()}`;
  const price = data.isFree ? 0 : data.pricePerDay;

  db.prepare(
    `INSERT INTO resources (id, owner_id, title, description, category, general_location, is_free, price_per_day, deposit_amount, min_duration_days, max_duration_days, condition, rules, handover_details, status, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0)`
  ).run(
    id,
    req.user!.id,
    data.title.trim(),
    data.description.trim(),
    data.category,
    data.generalLocation.trim(),
    data.isFree ? 1 : 0,
    price,
    data.depositAmount,
    data.minDurationDays,
    data.maxDurationDays,
    data.condition,
    data.rules.trim(),
    data.handoverDetails.trim()
  );

  const imgStmt = db.prepare(
    'INSERT INTO resource_images (id, resource_id, image_url, sort_order) VALUES (?, ?, ?, ?)'
  );
  data.images.forEach((url, idx) => {
    imgStmt.run(`img-${crypto.randomUUID()}`, id, url, idx);
  });

  db.prepare(
    `INSERT INTO resource_availability (id, resource_id, available_from, available_to, blocked_dates)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    `avail-${crypto.randomUUID()}`,
    id,
    data.availableFrom,
    data.availableTo,
    JSON.stringify(normalizedBlockedDates)
  );

  // Notify matching open requests
  const openReqs = db
    .prepare(`SELECT * FROM requests WHERE category = ? AND status IN ('Open', 'Matching')`)
    .all(data.category) as Record<string, unknown>[];
  for (const r of openReqs) {
    if (String(r.requester_id) !== req.user!.id) {
      createNotification({
        userId: String(r.requester_id),
        type: 'request_match',
        title: `New ${data.category} listing may match your request`,
        body: `"${data.title}" was just listed in ${data.generalLocation}.`,
        linkView: 'requests',
        linkId: String(r.id),
      });
    }
  }

  res.status(201).json({ resource: getResourceById(id) });
});

app.patch('/api/resources/:id', requireAuth, (req: AuthedRequest, res) => {
  const existing = getResourceById(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Listing not found' });
    return;
  }
  if (existing.ownerId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Only the owner can edit this listing.' });
    return;
  }

  if (req.body.status && ['active', 'paused', 'archived'].includes(req.body.status) && Object.keys(req.body).length === 1) {
    db.prepare('UPDATE resources SET status = ?, updated_at = datetime(\'now\') WHERE id = ?').run(
      req.body.status,
      existing.id
    );
    res.json({ resource: getResourceById(existing.id) });
    return;
  }

  const parsed = resourceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid resource fields' });
    return;
  }
  const data = parsed.data;
  if (data.availableTo < data.availableFrom) {
    res.status(400).json({ error: '"Available To" date must be on or after "Available From".' });
    return;
  }
  if (data.maxDurationDays < data.minDurationDays) {
    res.status(400).json({ error: 'Max duration must be >= minimum duration.' });
    return;
  }
  for (const img of data.images) {
    if (!isSafeImageUrl(img)) {
      res.status(400).json({ error: 'One or more image URLs are invalid.' });
      return;
    }
  }
  const normalizedBlockedDates = data.blockedDates
    .map((d) => d.trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

  const safety = validateListingSafety(data.title, data.description, data.rules);
  if (!safety.safe) {
    res.status(400).json({
      error: `Prohibited or unsafe item detected ("${safety.flaggedTerm}").`,
    });
    return;
  }

  db.prepare(
    `UPDATE resources
     SET title = ?, description = ?, category = ?, general_location = ?, is_free = ?, price_per_day = ?,
         deposit_amount = ?, min_duration_days = ?, max_duration_days = ?, condition = ?, rules = ?,
         handover_details = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    data.title.trim(),
    data.description.trim(),
    data.category,
    data.generalLocation.trim(),
    data.isFree ? 1 : 0,
    data.isFree ? 0 : data.pricePerDay,
    data.depositAmount,
    data.minDurationDays,
    data.maxDurationDays,
    data.condition,
    data.rules.trim(),
    data.handoverDetails.trim(),
    existing.id
  );

  db.prepare('DELETE FROM resource_images WHERE resource_id = ?').run(existing.id);
  const imgStmt = db.prepare(
    'INSERT INTO resource_images (id, resource_id, image_url, sort_order) VALUES (?, ?, ?, ?)'
  );
  data.images.forEach((url, idx) => {
    if (isSafeImageUrl(url)) {
      imgStmt.run(`img-${crypto.randomUUID()}`, existing.id, url, idx);
    }
  });

  db.prepare(
    `UPDATE resource_availability SET available_from = ?, available_to = ?, blocked_dates = ?, updated_at = datetime('now') WHERE resource_id = ?`
  ).run(data.availableFrom, data.availableTo, JSON.stringify(normalizedBlockedDates), existing.id);

  res.json({ resource: getResourceById(existing.id) });
});

app.delete('/api/resources/:id', requireAuth, (req: AuthedRequest, res) => {
  const existing = getResourceById(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Listing not found' });
    return;
  }
  if (existing.ownerId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Only the owner or admin can delete this listing.' });
    return;
  }
  db.prepare('DELETE FROM resources WHERE id = ?').run(existing.id);
  res.json({ ok: true });
});

// ---------- FAVORITES ROUTES ----------

app.get('/api/favorites', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT resource_id FROM favorites WHERE user_id = ?')
    .all(req.user!.id) as { resource_id: string }[];
  const ids = rows.map((r) => r.resource_id);
  const listings = listResources({ includeAllStatuses: true }).filter((l) => ids.includes(l.id));
  res.json({ favoriteIds: ids, favorites: listings });
});

app.post('/api/favorites/:resourceId', requireAuth, (req: AuthedRequest, res) => {
  const exists = db
    .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND resource_id = ?')
    .get(req.user!.id, req.params.resourceId);
  if (exists) {
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND resource_id = ?').run(
      req.user!.id,
      req.params.resourceId
    );
    res.json({ saved: false });
  } else {
    db.prepare('INSERT INTO favorites (user_id, resource_id) VALUES (?, ?)').run(
      req.user!.id,
      req.params.resourceId
    );
    res.json({ saved: true });
  }
});

// ---------- REQUESTS & DEMAND RADAR ROUTES ----------

app.get('/api/requests', (_req, res) => {
  const requests = listRequests();
  const resources = listResources();
  const demandRadar = computeDemandRadar(requests, resources);
  res.json({ requests, demandRadar });
});

app.get('/api/requests/:id/matches', (req: AuthedRequest, res) => {
  const requests = listRequests();
  const target = requests.find((r) => r.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Request not found' });
    return;
  }
  const user = getUserFromRequest(req);
  const resources = listResources();
  const matches = rankResourcesForRequest(
    target,
    resources,
    user?.preferredCategories || []
  );
  res.json({ request: target, matches });
});

const createRequestSchema = z.object({
  title: z.string().min(3).max(120),
  category: z.enum(RESOURCE_CATEGORIES),
  description: z.string().min(10).max(1500),
  generalLocation: z.string().min(2).max(100),
  neededFrom: z.string().min(8),
  neededTo: z.string().min(8),
  maxBudgetPerDay: z.number().min(0).max(5000),
  wantsFreeOnly: z.boolean(),
  preferredCondition: z.enum(['New', 'Like New', 'Good', 'Fair']),
  urgency: z.enum(['Flexible', 'This Week', 'Urgent']),
  additionalDetails: z.string().max(600).default(''),
});

app.post('/api/requests', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.restrictionLevel === 'restricted' || req.user!.restrictionLevel === 'suspended') {
    res.status(403).json({
      error: 'Your account currently has a posting restriction applied by moderation.',
    });
    return;
  }
  const parsed = createRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
    return;
  }
  const d = parsed.data;
  if (d.neededTo < d.neededFrom) {
    res.status(400).json({ error: '"Needed To" date must be on or after "Needed From".' });
    return;
  }
  const safety = validateListingSafety(d.title, d.description, d.additionalDetails);
  if (!safety.safe) {
    res.status(400).json({ error: 'Request contains prohibited or unsafe items.' });
    return;
  }

  const id = `req-${crypto.randomUUID()}`;
  const resources = listResources();
  const tempReq = {
    id,
    requesterId: req.user!.id,
    title: d.title.trim(),
    category: d.category,
    description: d.description.trim(),
    generalLocation: d.generalLocation.trim(),
    neededFrom: d.neededFrom,
    neededTo: d.neededTo,
    maxBudgetPerDay: d.wantsFreeOnly ? 0 : d.maxBudgetPerDay,
    wantsFreeOnly: d.wantsFreeOnly,
    preferredCondition: d.preferredCondition,
    urgency: d.urgency,
    additionalDetails: d.additionalDetails.trim(),
    status: 'Open' as const,
    isDemo: false,
    createdAt: new Date().toISOString(),
  };

  const matches = rankResourcesForRequest(tempReq, resources, req.user!.preferredCategories);
  const initialStatus = matches.length > 0 ? 'Matching' : 'Open';

  db.prepare(
    `INSERT INTO requests (id, requester_id, title, category, description, general_location, needed_from, needed_to, max_budget_per_day, wants_free_only, preferred_condition, urgency, additional_details, status, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    id,
    req.user!.id,
    tempReq.title,
    tempReq.category,
    tempReq.description,
    tempReq.generalLocation,
    tempReq.neededFrom,
    tempReq.neededTo,
    tempReq.maxBudgetPerDay,
    tempReq.wantsFreeOnly ? 1 : 0,
    tempReq.preferredCondition,
    tempReq.urgency,
    tempReq.additionalDetails,
    initialStatus
  );

  // Notify top 2 matching resource owners
  const notifiedOwners = new Set<string>();
  for (const m of matches.slice(0, 2)) {
    if (!notifiedOwners.has(m.resource.ownerId)) {
      notifiedOwners.add(m.resource.ownerId);
      createNotification({
        userId: m.resource.ownerId,
        type: 'request_match',
        title: `Community request matches "${m.resource.title}"`,
        body: `Someone in ${tempReq.generalLocation} needs a ${tempReq.category} item (${m.score}% match).`,
        linkView: 'requests',
        linkId: id,
      });
    }
  }

  res.status(201).json({
    request: { ...tempReq, status: initialStatus },
    matches,
  });
});

app.patch('/api/requests/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Request not found' });
    return;
  }
  if (String(row.requester_id) !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const status = String(req.body?.status || '');
  if (!['Open', 'Matching', 'Matched', 'Fulfilled', 'Cancelled'].includes(status)) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  db.prepare('UPDATE requests SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ ok: true });
});

// ---------- BOOKINGS WORKFLOW ROUTES ----------

app.get('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  res.json({ bookings: listBookingsForUser(req.user!.id) });
});

app.post('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.restrictionLevel === 'restricted' || req.user!.restrictionLevel === 'suspended') {
    res.status(403).json({
      error: 'Your account currently has a booking restriction applied by moderation.',
    });
    return;
  }
  const schema = z.object({
    resourceId: z.string().min(1),
    startDate: z.string().min(8),
    endDate: z.string().min(8),
    purposeNote: z.string().max(500).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid resource, start date, and end date required.' });
    return;
  }

  const resource = getResourceById(parsed.data.resourceId);
  if (!resource || resource.status !== 'active') {
    res.status(404).json({ error: 'Resource is not currently available.' });
    return;
  }
  if (resource.ownerId === req.user!.id) {
    res.status(400).json({ error: 'You cannot book your own listing.' });
    return;
  }

  // Check block list
  const isBlocked = db
    .prepare(
      'SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    )
    .get(req.user!.id, resource.ownerId, resource.ownerId, req.user!.id);
  if (isBlocked) {
    res.status(403).json({ error: 'Booking unavailable due to account privacy settings.' });
    return;
  }

  if (
    !isWithinAvailabilityWindow(
      parsed.data.startDate,
      parsed.data.endDate,
      resource.availableFrom,
      resource.availableTo,
      resource.blockedDates
    )
  ) {
    res.status(400).json({ error: 'Selected dates are outside the resource availability window or include blocked dates.' });
    return;
  }

  const totalDays = daysBetweenInclusive(parsed.data.startDate, parsed.data.endDate);
  if (totalDays < resource.minDurationDays || totalDays > resource.maxDurationDays) {
    res.status(400).json({
      error: `Booking duration must be between ${resource.minDurationDays} and ${resource.maxDurationDays} days.`,
    });
    return;
  }

  const existingBookings = db
    .prepare('SELECT id, start_date as startDate, end_date as endDate, status FROM bookings WHERE resource_id = ?')
    .all(resource.id) as { id: string; startDate: string; endDate: string; status: BookingStatus }[];

  if (hasBookingConflict(parsed.data.startDate, parsed.data.endDate, existingBookings)) {
    res.status(409).json({ error: 'Those dates conflict with an already confirmed or active booking.' });
    return;
  }

  const bookingId = `book-${crypto.randomUUID()}`;
  const estimatedTotal = resource.isFree ? 0 : resource.pricePerDay * totalDays;

  db.prepare(
    `INSERT INTO bookings (id, resource_id, borrower_id, owner_id, start_date, end_date, total_days, estimated_total, deposit_amount, status, purpose_note, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, 0)`
  ).run(
    bookingId,
    resource.id,
    req.user!.id,
    resource.ownerId,
    parsed.data.startDate,
    parsed.data.endDate,
    totalDays,
    estimatedTotal,
    resource.depositAmount,
    parsed.data.purposeNote.trim()
  );

  db.prepare(
    `INSERT INTO booking_events (id, booking_id, actor_id, event_type, note) VALUES (?, ?, ?, 'Booking Requested', ?)`
  ).run(`ev-${crypto.randomUUID()}`, bookingId, req.user!.id, parsed.data.purposeNote.trim() || 'Booking request submitted');

  // Create or reuse conversation for this booking
  const convId = `conv-${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO conversations (id, booking_id, resource_id, participant_a, participant_b) VALUES (?, ?, ?, ?, ?)`
  ).run(convId, bookingId, resource.id, req.user!.id, resource.ownerId);

  createNotification({
    userId: resource.ownerId,
    type: 'booking_request',
    title: `New booking request for ${resource.title}`,
    body: `${req.user!.displayName} requested ${parsed.data.startDate} to ${parsed.data.endDate}.`,
    linkView: 'bookings',
    linkId: bookingId,
  });

  const booking = listBookingsForUser(req.user!.id).find((b) => b.id === bookingId);
  res.status(201).json({ booking });
});

app.post('/api/bookings/:id/action', requireAuth, (req: AuthedRequest, res) => {
  const action = String(req.body?.action || '') as
    | 'accept'
    | 'decline'
    | 'cancel'
    | 'confirm_handover'
    | 'confirm_return'
    | 'dispute'
    | 'resolve_dispute';
  const note = String(req.body?.note || '').trim();

  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Booking not found' });
    return;
  }

  const bookingMeta = {
    id: String(row.id),
    resourceId: String(row.resource_id),
    ownerId: String(row.owner_id),
    borrowerId: String(row.borrower_id),
    status: String(row.status) as BookingStatus,
    startDate: String(row.start_date),
    endDate: String(row.end_date),
  };

  const perm = canPerformBookingAction(bookingMeta, req.user!.id, req.user!.role, action);
  if (!perm.allowed) {
    res.status(403).json({ error: perm.reason });
    return;
  }

  const isOwner = bookingMeta.ownerId === req.user!.id;
  const isBorrower = bookingMeta.borrowerId === req.user!.id;
  const otherUserId = isOwner ? bookingMeta.borrowerId : bookingMeta.ownerId;

  let nextStatus = bookingMeta.status;
  let eventLabel = '';
  let handoverBorrower = Boolean(row.handover_borrower_confirmed);
  let handoverOwner = Boolean(row.handover_owner_confirmed);
  let returnBorrower = Boolean(row.return_borrower_confirmed);
  let returnOwner = Boolean(row.return_owner_confirmed);

  if (action === 'accept') {
    const others = db
      .prepare('SELECT id, start_date as startDate, end_date as endDate, status FROM bookings WHERE resource_id = ?')
      .all(bookingMeta.resourceId) as { id: string; startDate: string; endDate: string; status: BookingStatus }[];
    if (hasBookingConflict(bookingMeta.startDate, bookingMeta.endDate, others, bookingMeta.id)) {
      res.status(409).json({ error: 'Cannot accept: dates now conflict with another active booking.' });
      return;
    }
    nextStatus = 'Handover Pending';
    eventLabel = 'Booking Accepted';
    createNotification({
      userId: bookingMeta.borrowerId,
      type: 'booking_accepted',
      title: 'Booking accepted',
      body: 'Your booking request was accepted. Coordinate safe handover in Messages.',
      linkView: 'bookings',
      linkId: bookingMeta.id,
    });
  } else if (action === 'decline') {
    nextStatus = 'Declined';
    eventLabel = 'Booking Declined';
    createNotification({
      userId: bookingMeta.borrowerId,
      type: 'booking_declined',
      title: 'Booking declined',
      body: note || 'The resource owner declined this request.',
      linkView: 'bookings',
      linkId: bookingMeta.id,
    });
  } else if (action === 'cancel') {
    nextStatus = 'Cancelled';
    eventLabel = 'Booking Cancelled';
    createNotification({
      userId: otherUserId,
      type: 'booking_update',
      title: 'Booking cancelled',
      body: `${req.user!.displayName} cancelled the booking.`,
      linkView: 'bookings',
      linkId: bookingMeta.id,
    });
  } else if (action === 'confirm_handover') {
    if (isBorrower) handoverBorrower = true;
    if (isOwner) handoverOwner = true;
    nextStatus = handoverBorrower && handoverOwner ? 'Active' : 'Handover Pending';
    eventLabel =
      nextStatus === 'Active'
        ? 'Handover Complete — Borrowing Active'
        : `${isOwner ? 'Owner' : 'Borrower'} Confirmed Handover`;
    createNotification({
      userId: otherUserId,
      type: 'booking_update',
      title: eventLabel,
      body:
        nextStatus === 'Active'
          ? 'Both parties confirmed handover. Booking is now active.'
          : `${req.user!.displayName} confirmed handover. Waiting for your confirmation.`,
      linkView: 'bookings',
      linkId: bookingMeta.id,
    });
  } else if (action === 'confirm_return') {
    if (isBorrower) returnBorrower = true;
    if (isOwner) returnOwner = true;
    nextStatus = returnBorrower && returnOwner ? 'Completed' : 'Return Pending';
    eventLabel =
      nextStatus === 'Completed'
        ? 'Return Complete — Booking Completed'
        : `${isOwner ? 'Owner' : 'Borrower'} Confirmed Return`;
    createNotification({
      userId: otherUserId,
      type: nextStatus === 'Completed' ? 'review_reminder' : 'booking_update',
      title: eventLabel,
      body:
        nextStatus === 'Completed'
          ? 'Return confirmed by both parties. You can now leave a verified review.'
          : `${req.user!.displayName} marked the item as returned. Please confirm receipt.`,
      linkView: 'bookings',
      linkId: bookingMeta.id,
    });
  } else if (action === 'dispute') {
    nextStatus = 'Disputed';
    eventLabel = 'Dispute Opened';
    const evidenceUrls = Array.isArray(req.body?.evidenceUrls)
      ? (req.body.evidenceUrls as unknown[])
          .filter((u): u is string => typeof u === 'string' && isSafeImageUrl(u))
          .slice(0, 4)
      : [];
    const reasonText =
      typeof req.body?.reason === 'string' && req.body.reason.trim().length >= 3
        ? req.body.reason.trim().slice(0, 140)
        : 'Booking dispute';
    db.prepare(
      `INSERT INTO reports (id, reporter_id, target_type, target_id, category, reason, details, evidence_urls, status)
       VALUES (?, ?, 'dispute', ?, 'booking_dispute', ?, ?, ?, 'open')`
    ).run(
      `rep-${crypto.randomUUID()}`,
      req.user!.id,
      bookingMeta.id,
      reasonText,
      note || 'Dispute opened by participant',
      JSON.stringify(evidenceUrls)
    );
    createNotification({
      userId: otherUserId,
      type: 'moderation',
      title: 'Dispute opened on booking',
      body: 'A participant flagged an issue on this booking for moderation review.',
      linkView: 'bookings',
      linkId: bookingMeta.id,
    });
  } else if (action === 'resolve_dispute') {
    nextStatus = 'Completed';
    eventLabel = 'Dispute Resolved by Admin';
  }

  db.prepare(
    `UPDATE bookings
     SET status = ?, handover_borrower_confirmed = ?, handover_owner_confirmed = ?,
         return_borrower_confirmed = ?, return_owner_confirmed = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    nextStatus,
    handoverBorrower ? 1 : 0,
    handoverOwner ? 1 : 0,
    returnBorrower ? 1 : 0,
    returnOwner ? 1 : 0,
    bookingMeta.id
  );

  db.prepare(
    `INSERT INTO booking_events (id, booking_id, actor_id, event_type, note) VALUES (?, ?, ?, ?, ?)`
  ).run(`ev-${crypto.randomUUID()}`, bookingMeta.id, req.user!.id, eventLabel, note);

  const updated = listBookingsForUser(req.user!.id).find((b) => b.id === bookingMeta.id);
  res.json({ booking: updated });
});

app.patch('/api/bookings/:id/safety', requireAuth, (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Booking not found' });
    return;
  }
  const isParticipant =
    String(row.owner_id) === req.user!.id || String(row.borrower_id) === req.user!.id;
  if (!isParticipant && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Only booking participants can update the condition checklist.' });
    return;
  }

  const checklist = normalizeConditionChecklist(
    req.body?.conditionChecklist ?? JSON.parse(String(row.condition_checklist || '{}'))
  );

  const sanitizePhotos = (raw: unknown, fallbackJson: string): string[] => {
    if (!Array.isArray(raw)) return JSON.parse(fallbackJson) as string[];
    return raw
      .filter((u): u is string => typeof u === 'string' && isSafeImageUrl(u))
      .slice(0, 6);
  };

  const handoverPhotos = sanitizePhotos(req.body?.handoverPhotos, String(row.handover_photos || '[]'));
  const returnPhotos = sanitizePhotos(req.body?.returnPhotos, String(row.return_photos || '[]'));

  db.prepare(
    `UPDATE bookings
     SET condition_checklist = ?, handover_photos = ?, return_photos = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    JSON.stringify(checklist),
    JSON.stringify(handoverPhotos),
    JSON.stringify(returnPhotos),
    String(row.id)
  );

  db.prepare(
    `INSERT INTO booking_events (id, booking_id, actor_id, event_type, note) VALUES (?, ?, ?, 'Condition Record Updated', ?)`
  ).run(
    `ev-${crypto.randomUUID()}`,
    String(row.id),
    req.user!.id,
    'Updated item condition checklist / inspection photos'
  );

  const updated = listBookingsForUser(req.user!.id).find((b) => b.id === String(row.id));
  res.json({ booking: updated });
});

// ---------- REVIEWS ROUTES ----------

app.post('/api/reviews', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    bookingId: z.string().min(1),
    rating: z.number().int().min(1).max(5),
    comment: z.string().min(5).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a 1-5 rating and a comment (5+ chars).' });
    return;
  }

  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(parsed.data.bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found' });
    return;
  }
  if (String(booking.status) !== 'Completed') {
    res.status(400).json({ error: 'Reviews can only be submitted after a completed transaction.' });
    return;
  }
  if (String(booking.borrower_id) !== req.user!.id) {
    res.status(403).json({ error: 'Only the borrower from this completed booking can submit a listing review.' });
    return;
  }
  const existingRev = db
    .prepare('SELECT id FROM reviews WHERE booking_id = ?')
    .get(parsed.data.bookingId);
  if (existingRev) {
    res.status(409).json({ error: 'A review has already been submitted for this transaction.' });
    return;
  }

  const reviewId = `rev-${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO reviews (id, booking_id, resource_id, reviewer_id, reviewee_id, rating, comment)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    reviewId,
    String(booking.id),
    String(booking.resource_id),
    req.user!.id,
    String(booking.owner_id),
    parsed.data.rating,
    parsed.data.comment.trim()
  );

  res.status(201).json({ ok: true, id: reviewId });
});

app.post('/api/reviews/:id/respond', requireAuth, (req: AuthedRequest, res) => {
  const response = String(req.body?.response || '').trim();
  if (response.length < 2) {
    res.status(400).json({ error: 'Response cannot be empty.' });
    return;
  }
  const rev = db.prepare('SELECT * FROM reviews WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!rev) {
    res.status(404).json({ error: 'Review not found' });
    return;
  }
  if (String(rev.reviewee_id) !== req.user!.id) {
    res.status(403).json({ error: 'Only the resource owner can respond to this review.' });
    return;
  }
  db.prepare('UPDATE reviews SET owner_response = ? WHERE id = ?').run(response, req.params.id);
  res.json({ ok: true });
});

// ---------- MESSAGING & NOTIFICATIONS ROUTES ----------

app.get('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
  res.json({ conversations: listConversationsForUser(req.user!.id) });
});

app.post('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
  const recipientId = String(req.body?.recipientId || '');
  const resourceId = req.body?.resourceId ? String(req.body.resourceId) : null;
  if (!recipientId || recipientId === req.user!.id) {
    res.status(400).json({ error: 'Valid recipient required' });
    return;
  }

  const existing = db
    .prepare(
      `SELECT id FROM conversations
       WHERE ((participant_a = ? AND participant_b = ?) OR (participant_a = ? AND participant_b = ?))
         AND (resource_id IS ? OR resource_id = ?)`
    )
    .get(req.user!.id, recipientId, recipientId, req.user!.id, resourceId, resourceId) as
    | { id: string }
    | undefined;

  if (existing) {
    res.json({ conversationId: existing.id });
    return;
  }

  const id = `conv-${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO conversations (id, resource_id, participant_a, participant_b) VALUES (?, ?, ?, ?)`
  ).run(id, resourceId, req.user!.id, recipientId);

  res.status(201).json({ conversationId: id });
});

app.get('/api/conversations/:id/messages', requireAuth, (req: AuthedRequest, res) => {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  if (String(conv.participant_a) !== req.user!.id && String(conv.participant_b) !== req.user!.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  db.prepare(
    'UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND sender_id <> ?'
  ).run(req.params.id, req.user!.id);
  res.json({ messages: listMessages(req.params.id) });
});

app.post('/api/conversations/:id/messages', requireAuth, (req: AuthedRequest, res) => {
  const body = String(req.body?.body || '').trim();
  if (!body || body.length > 2000) {
    res.status(400).json({ error: 'Message must be 1–2000 characters.' });
    return;
  }
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  const a = String(conv.participant_a);
  const b = String(conv.participant_b);
  if (a !== req.user!.id && b !== req.user!.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const otherId = a === req.user!.id ? b : a;
  const blocked = db
    .prepare(
      'SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    )
    .get(req.user!.id, otherId, otherId, req.user!.id);
  if (blocked) {
    res.status(403).json({ error: 'Cannot message a blocked user.' });
    return;
  }

  const msgId = `msg-${crypto.randomUUID()}`;
  db.prepare(
    'INSERT INTO messages (id, conversation_id, sender_id, body, is_read) VALUES (?, ?, ?, ?, 0)'
  ).run(msgId, req.params.id, req.user!.id, body);

  createNotification({
    userId: otherId,
    type: 'new_message',
    title: `New message from ${req.user!.displayName}`,
    body: body.slice(0, 90),
    linkView: 'messages',
    linkId: req.params.id,
  });

  res.status(201).json({ messages: listMessages(req.params.id) });
});

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  res.json({ notifications: listNotificationsForUser(req.user!.id) });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

// ---------- TRUST & SAFETY (REPORTING & BLOCKING) ----------

app.post('/api/reports', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    targetType: z.enum(['user', 'listing', 'review', 'dispute']),
    targetId: z.string().min(1),
    category: z
      .enum([
        'suspicious_listing',
        'misleading_info',
        'harassment',
        'unsafe_behavior',
        'booking_dispute',
        'fraud_concern',
        'review_abuse',
      ])
      .default('suspicious_listing'),
    reason: z.string().min(3).max(160),
    details: z.string().max(1500).default(''),
    evidenceUrls: z.array(z.string()).max(4).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select a category and reason for this report.' });
    return;
  }

  const cleanEvidence = parsed.data.evidenceUrls.filter((u) => isSafeImageUrl(u));
  const id = `rep-${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, category, reason, details, evidence_urls, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')`
  ).run(
    id,
    req.user!.id,
    parsed.data.targetType,
    parsed.data.targetId,
    parsed.data.category as ReportCategory,
    parsed.data.reason.trim(),
    parsed.data.details.trim(),
    JSON.stringify(cleanEvidence)
  );

  if (parsed.data.targetType === 'review') {
    db.prepare('UPDATE reviews SET is_reported = 1 WHERE id = ?').run(parsed.data.targetId);
  }
  res.status(201).json({ ok: true, id });
});

app.get('/api/blocks', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT ub.blocked_id, p.display_name, p.username, ub.created_at
       FROM user_blocks ub
       JOIN profiles p ON p.id = ub.blocked_id
       WHERE ub.blocker_id = ?`
    )
    .all(req.user!.id) as Record<string, unknown>[];
  res.json({
    blockedUsers: rows.map((r) => ({
      id: String(r.blocked_id),
      displayName: String(r.display_name),
      username: String(r.username),
      createdAt: String(r.created_at),
    })),
  });
});

app.post('/api/blocks', requireAuth, (req: AuthedRequest, res) => {
  const targetUserId = String(req.body?.userId || '');
  if (!targetUserId || targetUserId === req.user!.id) {
    res.status(400).json({ error: 'Invalid user ID' });
    return;
  }
  db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(
    req.user!.id,
    targetUserId
  );
  res.json({ ok: true });
});

app.delete('/api/blocks/:userId', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(
    req.user!.id,
    req.params.userId
  );
  res.json({ ok: true });
});

// ---------- PROTECTED ADMIN ROUTES (Server-Side RBAC) ----------

app.get('/api/admin/early-access', requireAdmin, (_req, res) => {
  const rows = db.prepare(
    `SELECT id, email, city_area, interest, consented_at, created_at
     FROM early_access_signups
     ORDER BY created_at DESC
     LIMIT 500`
  ).all() as Record<string, unknown>[];

  res.json({
    signups: rows.map((row) => ({
      id: String(row.id),
      email: String(row.email),
      cityArea: String(row.city_area),
      interest: String(row.interest),
      consentedAt: String(row.consented_at),
      createdAt: String(row.created_at),
    })),
  });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM profiles').get() as { c: number }).c;
  const activeUsers = (
    db.prepare('SELECT COUNT(*) as c FROM profiles WHERE is_suspended = 0').get() as { c: number }
  ).c;
  const totalListings = (db.prepare('SELECT COUNT(*) as c FROM resources').get() as { c: number }).c;
  const bookingRequests = (db.prepare('SELECT COUNT(*) as c FROM bookings').get() as { c: number }).c;
  const completedBookings = (
    db.prepare("SELECT COUNT(*) as c FROM bookings WHERE status = 'Completed'").get() as { c: number }
  ).c;
  const unfulfilledRequests = (
    db.prepare("SELECT COUNT(*) as c FROM requests WHERE status IN ('Open', 'Matching')").get() as {
      c: number;
    }
  ).c;
  const openReportsCount = (
    db.prepare("SELECT COUNT(*) as c FROM reports WHERE status IN ('open', 'under_review')").get() as {
      c: number;
    }
  ).c;

  const popularCategories = db
    .prepare(
      `SELECT category, COUNT(*) as count FROM resources WHERE status = 'active' GROUP BY category ORDER BY count DESC`
    )
    .all() as { category: string; count: number }[];

  const users = (
    db.prepare('SELECT * FROM profiles ORDER BY created_at DESC').all() as Record<string, unknown>[]
  ).map((r) => ({
    ...mapUserProfile(r, isUserAdmin(String(r.id))),
    isSuspended: Boolean(r.is_suspended),
  }));

  const listings = listResources({ includeAllStatuses: true });
  const requests = listRequests();
  const bookings = (
    db
      .prepare(
        `SELECT b.*, res.title as resource_title, pb.display_name as borrower_name, po.display_name as owner_name
         FROM bookings b
         JOIN resources res ON res.id = b.resource_id
         JOIN profiles pb ON pb.id = b.borrower_id
         JOIN profiles po ON po.id = b.owner_id
         ORDER BY b.created_at DESC`
      )
      .all() as Record<string, unknown>[]
  ).map((r) => ({
    id: String(r.id),
    resourceTitle: String(r.resource_title),
    borrowerName: String(r.borrower_name),
    ownerName: String(r.owner_name),
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    status: String(r.status),
    estimatedTotal: Number(r.estimated_total),
  }));

  const reports = listReports();
  const flaggedReviews = (
    db
      .prepare(
        `SELECT rev.*, p.display_name as reviewer_name, res.title as resource_title
         FROM reviews rev
         JOIN profiles p ON p.id = rev.reviewer_id
         JOIN resources res ON res.id = rev.resource_id
         ORDER BY rev.is_reported DESC, rev.created_at DESC`
      )
      .all() as Record<string, unknown>[]
  ).map((r) => ({
    id: String(r.id),
    bookingId: String(r.booking_id),
    resourceTitle: String(r.resource_title),
    reviewerName: String(r.reviewer_name),
    rating: Number(r.rating),
    comment: String(r.comment),
    isReported: Boolean(r.is_reported),
    createdAt: String(r.created_at),
  }));

  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all();
  const moderationLogs = listModerationLogs();

  res.json({
    analytics: {
      totalUsers,
      activeUsers,
      totalListings,
      bookingRequests,
      completedBookings,
      unfulfilledRequests,
      openReportsCount,
      popularCategories,
    },
    users,
    listings,
    requests,
    bookings,
    reports,
    reviews: flaggedReviews,
    moderationLogs,
    categories,
    settings: getPlatformSettings(),
  });
});

app.patch('/api/admin/users/:id/suspend', requireAdmin, (req: AuthedRequest, res) => {
  if (req.params.id === req.user!.id) {
    res.status(400).json({ error: 'Admins cannot suspend themselves.' });
    return;
  }
  const suspend = Boolean(req.body?.suspend);
  const nextLevel: RestrictionLevel = suspend ? 'suspended' : 'none';
  db.prepare('UPDATE profiles SET is_suspended = ?, restriction_level = ? WHERE id = ?').run(
    suspend ? 1 : 0,
    nextLevel,
    req.params.id
  );
  recordModerationLog({
    actorId: req.user!.id,
    actorName: req.user!.displayName,
    actionType: suspend ? 'user_suspended' : 'user_restored',
    targetType: 'user',
    targetId: req.params.id,
    summary: suspend
      ? 'Account suspended by admin moderation (Demo Mode)'
      : 'Account restored to active standing',
  });
  res.json({ ok: true });
});

app.patch('/api/admin/users/:id/restrict', requireAdmin, (req: AuthedRequest, res) => {
  if (req.params.id === req.user!.id) {
    res.status(400).json({ error: 'Admins cannot restrict themselves.' });
    return;
  }
  const level = String(req.body?.restrictionLevel || 'none') as RestrictionLevel;
  const note = String(req.body?.note || '').trim();
  if (!['none', 'warning', 'restricted', 'suspended'].includes(level)) {
    res.status(400).json({ error: 'Invalid restriction level' });
    return;
  }
  const isSuspended = level === 'suspended' ? 1 : 0;
  db.prepare('UPDATE profiles SET restriction_level = ?, is_suspended = ? WHERE id = ?').run(
    level,
    isSuspended,
    req.params.id
  );
  recordModerationLog({
    actorId: req.user!.id,
    actorName: req.user!.displayName,
    actionType: `user_restriction_${level}`,
    targetType: 'user',
    targetId: req.params.id,
    summary: note || `Set member restriction level to "${level}"`,
  });
  createNotification({
    userId: req.params.id,
    type: 'moderation',
    title: 'Account Safety Standing Updated',
    body:
      level === 'none'
        ? 'Any prior account restrictions have been lifted.'
        : `A moderator set your account status to "${level}". ${note}`.trim(),
    linkView: 'safety',
  });
  res.json({ ok: true, restrictionLevel: level });
});

app.patch('/api/admin/resources/:id/moderate', requireAdmin, (req: AuthedRequest, res) => {
  const status = String(req.body?.status || '');
  if (!['active', 'paused', 'removed'].includes(status)) {
    res.status(400).json({ error: 'Invalid moderation status' });
    return;
  }
  db.prepare('UPDATE resources SET status = ?, updated_at = datetime(\'now\') WHERE id = ?').run(
    status,
    req.params.id
  );
  recordModerationLog({
    actorId: req.user!.id,
    actorName: req.user!.displayName,
    actionType: `listing_${status}`,
    targetType: 'listing',
    targetId: req.params.id,
    summary: `Updated listing moderation status to "${status}"`,
  });
  res.json({ ok: true });
});

app.patch('/api/admin/reports/:id', requireAdmin, (req: AuthedRequest, res) => {
  const status = String(req.body?.status || '');
  const adminNotes = String(req.body?.adminNotes || '').trim();
  if (!['open', 'under_review', 'resolved', 'dismissed'].includes(status)) {
    res.status(400).json({ error: 'Invalid report status' });
    return;
  }
  db.prepare('UPDATE reports SET status = ?, admin_notes = ? WHERE id = ?').run(
    status,
    adminNotes || null,
    req.params.id
  );
  recordModerationLog({
    actorId: req.user!.id,
    actorName: req.user!.displayName,
    actionType: `report_${status}`,
    targetType: 'report',
    targetId: req.params.id,
    summary: `Report marked "${status}"${adminNotes ? ` — ${adminNotes}` : ''}`,
  });
  res.json({ ok: true });
});

app.patch('/api/admin/reviews/:id/clear-flag', requireAdmin, (req: AuthedRequest, res) => {
  db.prepare('UPDATE reviews SET is_reported = 0 WHERE id = ?').run(req.params.id);
  recordModerationLog({
    actorId: req.user!.id,
    actorName: req.user!.displayName,
    actionType: 'review_flag_cleared',
    targetType: 'review',
    targetId: req.params.id,
    summary: 'Cleared review report flag and kept verified review published',
  });
  res.json({ ok: true });
});

app.delete('/api/admin/reviews/:id', requireAdmin, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM reviews WHERE id = ?').run(req.params.id);
  recordModerationLog({
    actorId: req.user!.id,
    actorName: req.user!.displayName,
    actionType: 'review_deleted',
    targetType: 'review',
    targetId: req.params.id,
    summary: 'Removed reported review from marketplace',
  });
  res.json({ ok: true });
});

app.patch('/api/admin/settings', requireAdmin, (req, res) => {
  const schema = z.object({
    commissionPercent: z.number().min(0).max(30),
    featuredListingFee: z.number().min(0).max(100),
    businessPlanMonthly: z.number().min(0).max(500),
    institutionalAnnual: z.number().min(0).max(5000),
    maintenanceNotice: z.string().max(300),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid settings payload' });
    return;
  }
  const s = parsed.data;
  db.prepare(
    `UPDATE platform_settings
     SET commission_percent = ?, featured_listing_fee = ?, business_plan_monthly = ?,
         institutional_annual = ?, payments_enabled = 0, maintenance_notice = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    s.commissionPercent,
    s.featuredListingFee,
    s.businessPlanMonthly,
    s.institutionalAnnual,
    s.maintenanceNotice.trim()
  );
  res.json({ settings: getPlatformSettings() });
});

// ---------- GOOGLE MAPS GROUNDING ROUTE ----------

const mapsSpotsSchema = z.object({
  generalLocation: z.string().min(2).max(120),
  resourceCategory: z.string().max(60).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

app.post('/api/maps/meetup-spots', async (req, res) => {
  if (!checkAuthRateLimit(req.ip || 'unknown')) {
    res.status(429).json({ error: 'Too many requests. Please wait a minute.' });
    return;
  }
  const parsed = mapsSpotsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid generalLocation is required.' });
    return;
  }
  try {
    const result = await findSafeMeetupSpotsWithGemini(parsed.data);
    res.json(result);
  } catch (err) {
    if (err instanceof MapsGroundingError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    res.status(502).json({ error: 'Unable to reach Google Maps Grounding service.' });
  }
});

// ---------- VITE / STATIC SERVING ----------

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  if (!isProductionRuntime()) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found.' });
    });
    app.use(express.static(distDir));
    // Express 4 route patterns do not support Express 5's named wildcard syntax.
    // A RegExp fallback serves the SPA shell for direct public URLs such as /pricing.
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SHARESPACE server listening on http://localhost:${PORT}`);
    startBackupScheduler();
  });
}

if (process.env.SHARESPACE_NO_LISTEN !== '1') {
  startServer();
}
