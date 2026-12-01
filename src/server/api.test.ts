import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { RESOURCE_CATEGORIES } from '../shared/types';
import { isSafeMediaUrl, isValidIsoDateString } from '../shared/bookingRules';
import {
  formatSupabaseAuthError,
  getSupabaseClient,
  getSupabaseClientConfig,
  isSupabaseClientConfigured,
  normalizeSupabaseProjectUrl,
  supabaseAuth,
  verifySupabaseSchemaReady,
} from '../lib/supabase';
import {
  bookingsService,
  favoritesService,
  notificationsService,
  profilesService,
  requestsService,
  resourcesService,
  reviewsService,
} from '../lib/supabaseServices';

process.env.SHARESPACE_NO_LISTEN = '1';
const TEST_DB_PATH = path.join(os.tmpdir(), `sharespace-test-${process.pid}-${Date.now()}.db`);
process.env.SHARESPACE_DB_PATH = TEST_DB_PATH;

after(() => {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${TEST_DB_PATH}${suffix}`;

    if (fs.existsSync(file)) {
      try {
        fs.rmSync(file, { force: true, maxRetries: 5, retryDelay: 200 });
      } catch (error) {
        console.warn(`Could not remove test database file: ${file}`, error);
      }
    }
  }
});

const { app } = await import('../../server');

async function startTestServer(): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function apiJson(
  baseUrl: string,
  path: string,
  opts?: { method?: string; body?: unknown; token?: string }
): Promise<{ status: number; data: Record<string, any> }> {
  const headers: Record<string, string> = {};
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts?.method || 'GET',
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json()) as Record<string, any>;
  return { status: res.status, data };
}

test('API end-to-end security, RBAC, prohibited items, and booking workflow', async () => {
  const srv = await startTestServer();
  try {
    // 1. Health check & non-secret config status
    const health = await apiJson(srv.baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.demoModeActive, true);
    assert.equal(health.data.supabaseClientConfigured, false);
    assert.equal(health.data.publicKeyType, 'none');
    assert.equal(health.data.serviceRoleConfigured, false);
    assert.equal(health.data.databaseEngine, 'sqlite');
    assert.equal(health.data.authProvider, 'local-session');
    assert.equal(health.data.supabaseSdkInstalled, true);
    assert.equal(health.data.supabaseAdapterConnected, false);

    // 2. Demo login as Maya (non-admin) & verify admin route is blocked (403)
    const mayaLogin = await apiJson(srv.baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'maya.lin@sharespace.demo' },
    });
    assert.equal(mayaLogin.status, 200);
    assert.ok(mayaLogin.data.token);
    const mayaToken = mayaLogin.data.token as string;

    const forbiddenAdmin = await apiJson(srv.baseUrl, '/api/admin/overview', { token: mayaToken });
    assert.equal(forbiddenAdmin.status, 403);

    // 2b. Verify Maya's completed booking includes existingReview
    const mayaBookings = await apiJson(srv.baseUrl, '/api/bookings', { token: mayaToken });
    assert.equal(mayaBookings.status, 200);
    const completedBooking = (mayaBookings.data.bookings as Array<Record<string, any>>).find(
      (b) => b.id === 'book-completed-1'
    );
    assert.ok(completedBooking);
    assert.ok(completedBooking.existingReview);
    assert.equal(completedBooking.existingReview.rating, 5);

    // 2c. Verify CSRF protection rejects cookie-authenticated mutating calls without X-Requested-With or same-origin Origin
    const csrfBlocked = await fetch(`${srv.baseUrl}/api/favorites/res-sony-a7iv`, {
      method: 'POST',
      headers: {
        Cookie: `sharespace_sid=${encodeURIComponent(mayaToken)}`,
      },
    });
    assert.equal(csrfBlocked.status, 403);

    // 3. Prohibited item filter rejects unsafe listing creation
    const unsafeCreate = await apiJson(srv.baseUrl, '/api/resources', {
      method: 'POST',
      token: mayaToken,
      body: {
        title: 'Vintage Handgun Safe Test',
        description: 'Testing prohibited item filter for weapon listing safety.',
        category: 'Other',
        generalLocation: 'North Campus',
        isFree: true,
        pricePerDay: 0,
        depositAmount: 0,
        minDurationDays: 1,
        maxDurationDays: 5,
        condition: 'Good',
        rules: '',
        handoverDetails: '',
        availableFrom: '2026-11-30',
        availableTo: '2027-06-30',
        blockedDates: [],
        images: ['svg:other'],
      },
    });
    assert.equal(unsafeCreate.status, 400);

    // 4. Booking own listing is rejected (400)
    const selfBook = await apiJson(srv.baseUrl, '/api/bookings', {
      method: 'POST',
      token: mayaToken,
      body: {
        resourceId: 'res-laser-projector',
        startDate: '2027-01-10',
        endDate: '2027-01-11',
        purposeNote: 'Self booking check',
      },
    });
    assert.equal(selfBook.status, 400);

    // 5. Conflict check against active booking (res-laser-projector is active 2026-11-29..2026-12-01)
    const samLogin = await apiJson(srv.baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'sam.patel@sharespace.demo' },
    });
    const samToken = samLogin.data.token as string;

    const conflictBook = await apiJson(srv.baseUrl, '/api/bookings', {
      method: 'POST',
      token: samToken,
      body: {
        resourceId: 'res-laser-projector',
        startDate: '2026-11-30',
        endDate: '2026-12-01',
        purposeNote: 'Overlap check',
      },
    });
    assert.equal(conflictBook.status, 409);

    // 6. Demo admin login unlocks /api/admin/overview
    const adminLogin = await apiJson(srv.baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'admin@sharespace.demo' },
    });
    assert.equal(adminLogin.status, 200);
    const adminOverview = await apiJson(srv.baseUrl, '/api/admin/overview', {
      token: adminLogin.data.token as string,
    });
    assert.equal(adminOverview.status, 200);
    assert.ok(adminOverview.data.analytics.totalListings >= 10);

    // 7. Verify HTTP session cookie omits Secure on plain HTTP and authenticates subsequent requests
    const cookieLoginRes = await fetch(`${srv.baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maya.lin@sharespace.demo' }),
    });
    const setCookieHeader = cookieLoginRes.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('sharespace_sid='), 'Set-Cookie should include sharespace_sid');
    assert.equal(setCookieHeader.includes('Secure'), false, 'Plain HTTP response must not force Secure cookie');

    const cookiePair = setCookieHeader.split(';')[0];
    const meWithCookie = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    const meJson = (await meWithCookie.json()) as Record<string, any>;
    assert.equal(meWithCookie.status, 200);
    assert.equal(meJson.user?.email, 'maya.lin@sharespace.demo');

    // 8. Maps Grounding endpoint validates inputs & returns explicit 503 when GEMINI_API_KEY is unset
    const badMapReq = await apiJson(srv.baseUrl, '/api/maps/meetup-spots', {
      method: 'POST',
      body: { generalLocation: '' },
    });
    assert.equal(badMapReq.status, 400);

    if (!process.env.GEMINI_API_KEY) {
      const noKeyMapReq = await apiJson(srv.baseUrl, '/api/maps/meetup-spots', {
        method: 'POST',
        body: { generalLocation: 'North Campus', resourceCategory: 'Cameras' },
      });
      assert.equal(noKeyMapReq.status, 503);
      assert.equal(noKeyMapReq.data.code, 'MISSING_GEMINI_API_KEY');
    }

    // 9. Phone verification demo workflow (never claims external ID KYC verification)
    const phoneReq = await apiJson(srv.baseUrl, '/api/auth/verify-phone', {
      method: 'POST',
      token: samToken,
      body: { phone: '2065550199' },
    });
    assert.equal(phoneReq.status, 200);
    assert.ok(phoneReq.data.demoPhoneCode);

    const phoneConfirm = await apiJson(srv.baseUrl, '/api/auth/verify-phone', {
      method: 'POST',
      token: samToken,
      body: { code: phoneReq.data.demoPhoneCode },
    });
    assert.equal(phoneConfirm.status, 200);
    assert.equal(phoneConfirm.data.phoneVerified, true);
    assert.equal(phoneConfirm.data.phoneLast4, '0199');

    const samProfile = await apiJson(srv.baseUrl, '/api/profiles/user-sam');
    assert.equal(samProfile.status, 200);
    assert.equal(samProfile.data.profile.phoneVerified, true);
    assert.equal(samProfile.data.profile.identityVerified, false);
    assert.ok(samProfile.data.trustSummary.memberSince);
    assert.ok(samProfile.data.trustSummary.accountAgeLabel);

    // 10. Booking condition checklist & photo update (only participant allowed)
    const checklistUpdate = await apiJson(srv.baseUrl, '/api/bookings/book-active-1/safety', {
      method: 'PATCH',
      token: samToken,
      body: {
        conditionChecklist: {
          itemMatchesDescription: true,
          accessoriesComplete: true,
          functionalCheckPassed: true,
          returnWindowAgreed: true,
          handoverConditionNotes: 'Lens and HDMI port checked together',
        },
        handoverPhotos: ['/src/assets/images/item_projector_cinema_1796048183480.jpg'],
      },
    });
    assert.equal(checklistUpdate.status, 200);
    assert.equal(checklistUpdate.data.booking.conditionChecklist.accessoriesComplete, true);
    assert.equal(checklistUpdate.data.booking.handoverPhotos.length, 1);

    // Non-participant (Alex) blocked from updating checklist
    const alexLogin = await apiJson(srv.baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'alex.rivera@sharespace.demo' },
    });
    const alexToken = alexLogin.data.token as string;
    const checklistBlocked = await apiJson(srv.baseUrl, '/api/bookings/book-active-1/safety', {
      method: 'PATCH',
      token: alexToken,
      body: { conditionChecklist: { itemMatchesDescription: false } },
    });
    assert.equal(checklistBlocked.status, 403);

    // 11. Duplicate review & incomplete booking review rejected; report review flags it in moderation
    const dupReview = await apiJson(srv.baseUrl, '/api/reviews', {
      method: 'POST',
      token: mayaToken,
      body: { bookingId: 'book-completed-1', rating: 4, comment: 'Duplicate review test' },
    });
    assert.equal(dupReview.status, 409);

    const pendingReview = await apiJson(srv.baseUrl, '/api/reviews', {
      method: 'POST',
      token: samToken,
      body: { bookingId: 'book-active-1', rating: 5, comment: 'Too early before completion' },
    });
    assert.equal(pendingReview.status, 400);

    const reportReview = await apiJson(srv.baseUrl, '/api/reports', {
      method: 'POST',
      token: samToken,
      body: {
        targetType: 'review',
        targetId: 'rev-1',
        category: 'review_abuse',
        reason: 'Needs moderation review check',
        details: 'Automated audit verification report',
        evidenceUrls: [],
      },
    });
    assert.equal(reportReview.status, 201);

    // 12. Admin clear flag, user restriction enforcement, and moderationLogs
    const adminToken = adminLogin.data.token as string;
    const clearFlag = await apiJson(srv.baseUrl, '/api/admin/reviews/rev-1/clear-flag', {
      method: 'PATCH',
      token: adminToken,
    });
    assert.equal(clearFlag.status, 200);

    const restrictSam = await apiJson(srv.baseUrl, '/api/admin/users/user-sam/restrict', {
      method: 'PATCH',
      token: adminToken,
      body: { restrictionLevel: 'restricted', note: 'Testing restriction guard' },
    });
    assert.equal(restrictSam.status, 200);

    const blockedBookAttempt = await apiJson(srv.baseUrl, '/api/bookings', {
      method: 'POST',
      token: samToken,
      body: {
        resourceId: 'res-camera-xt4',
        startDate: '2027-02-10',
        endDate: '2027-02-12',
        purposeNote: 'Should be blocked while restricted',
      },
    });
    assert.equal(blockedBookAttempt.status, 403);

    // Restore Sam so demo state remains clean
    const restoreSam = await apiJson(srv.baseUrl, '/api/admin/users/user-sam/restrict', {
      method: 'PATCH',
      token: adminToken,
      body: { restrictionLevel: 'none', note: 'Restored after verification test' },
    });
    assert.equal(restoreSam.status, 200);

    const postModOverview = await apiJson(srv.baseUrl, '/api/admin/overview', {
      token: adminToken,
    });
    assert.equal(postModOverview.status, 200);
    assert.ok(Array.isArray(postModOverview.data.moderationLogs));
    assert.ok(postModOverview.data.moderationLogs.length >= 2);

    // 13. Public profile masks phoneLast4 for anonymous/other callers while returning it to owner
    const publicSam = await apiJson(srv.baseUrl, '/api/profiles/user-sam');
    assert.equal(publicSam.status, 200);
    assert.equal(publicSam.data.profile.phoneLast4, null);

    const otherUserSam = await apiJson(srv.baseUrl, '/api/profiles/user-sam', { token: alexToken });
    assert.equal(otherUserSam.status, 200);
    assert.equal(otherUserSam.data.profile.phoneLast4, null);

    const selfSam = await apiJson(srv.baseUrl, '/api/profiles/user-sam', { token: samToken });
    assert.equal(selfSam.status, 200);
    assert.equal(selfSam.data.profile.phoneLast4, '0199');
  } finally {
    await srv.close();
  }
});

test('Supabase migrations include all required tables, RLS, seeds, and keep secrets server-side', () => {
  const migrationsDir = path.resolve(process.cwd(), 'supabase', 'migrations');
  const m1 = fs.readFileSync(path.join(migrationsDir, '001_initial_schema.sql'), 'utf8');
  const m2 = fs.readFileSync(
    path.join(migrationsDir, '002_trust_safety_and_rls_hardening.sql'),
    'utf8'
  );
  const m3 = fs.readFileSync(
    path.join(migrationsDir, '003_seed_categories_and_settings.sql'),
    'utf8'
  );
  const m4 = fs.readFileSync(
    path.join(migrationsDir, '004_auth_profile_trigger.sql'),
    'utf8'
  );
  const m5 = fs.readFileSync(
    path.join(migrationsDir, '005_rls_notifications_and_messaging_triggers.sql'),
    'utf8'
  );
  const combinedSql = `${m1}\n${m2}\n${m3}\n${m4}\n${m5}`.toLowerCase();

  const requiredTables = [
    'profiles',
    'resources',
    'categories',
    'resource_images',
    'resource_availability',
    'favorites',
    'requests',
    'bookings',
    'booking_events',
    'reviews',
    'notifications',
    'reports',
    'user_blocks',
    'verification_records',
    'admin_roles',
    'conversations',
    'messages',
    'moderation_logs',
    'platform_settings',
  ];

  for (const table of requiredTables) {
    assert.ok(
      combinedSql.includes(`create table if not exists public.${table}`),
      `Missing table definition: ${table}`
    );
    assert.ok(
      combinedSql.includes(`alter table public.${table} enable row level security`),
      `Missing RLS enablement for table: ${table}`
    );
  }

  for (const cat of RESOURCE_CATEGORIES) {
    assert.ok(
      m3.includes(`'${cat}'`),
      `Missing category seed in 003_seed_categories_and_settings.sql: ${cat}`
    );
  }

  assert.ok(m2.includes('guard_profile_sensitive_columns'));
  assert.ok(m2.includes('guard_booking_integrity'));
  assert.ok(m2.includes('guard_review_update'));
  assert.ok(m2.includes('public.public_profiles'));
  assert.ok(m2.includes('sharespace.internal_auth_sync'));
  assert.ok(m2.includes('v_blocked_conflict'));
  assert.ok(m2.includes('new.purpose_note is distinct from old.purpose_note'));
  assert.ok(m4.includes('handle_new_auth_user'));
  assert.ok(m4.includes('sync_auth_email_verified'));
  assert.ok(m4.includes("set_config('sharespace.internal_auth_sync'"));
  assert.ok(m5.includes('increment_resource_views'));
  assert.ok(m5.includes('get_resource_booked_ranges'));
  assert.ok(m5.includes('get_member_trust_stats'));
  assert.ok(m5.includes('handle_booking_created_side_effects'));
  assert.ok(m5.includes('handle_booking_status_side_effects'));
  assert.ok(m5.includes('handle_new_message_notification'));
  assert.ok(m5.includes('handle_report_created_side_effects'));
  assert.ok(m5.includes('v_actor is distinct from new.owner_id and v_actor is distinct from new.borrower_id'));

  // Ensure server-side secrets and server modules are never imported/referenced in client folders
  const clientFolders = ['pages', 'components', 'context', 'lib'];
  for (const folder of clientFolders) {
    const dir = path.resolve(process.cwd(), 'src', folder);
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue;
      const src = fs.readFileSync(path.join(dir, file), 'utf8');
      assert.equal(
        src.includes('SUPABASE_SERVICE_ROLE_KEY'),
        false,
        `Client file src/${folder}/${file} must not reference SUPABASE_SERVICE_ROLE_KEY`
      );
      assert.equal(
        src.includes('SESSION_SECRET'),
        false,
        `Client file src/${folder}/${file} must not reference SESSION_SECRET`
      );
      assert.equal(
        src.includes('supabaseAdmin'),
        false,
        `Client file src/${folder}/${file} must not import supabaseAdmin`
      );
    }
  }
});

test('Supabase client auth and DB service layers fall back safely without credentials', async () => {
  assert.equal(isSupabaseClientConfigured(), false);
  assert.equal(getSupabaseClient(), null);
  assert.equal(supabaseAuth.isReady(), false);

  const schemaCheck = await verifySupabaseSchemaReady();
  assert.equal(schemaCheck.configured, false);
  assert.equal(schemaCheck.schemaReady, false);

  // Supports both VITE_SUPABASE_PUBLISHABLE_KEY and VITE_SUPABASE_ANON_KEY (prefers publishable)
  const pubCfg = getSupabaseClientConfig({
    VITE_SUPABASE_URL: 'https://demo-mumbai.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_123',
    VITE_SUPABASE_ANON_KEY: 'legacy_anon_456',
  });
  assert.equal(pubCfg.configured, true);
  assert.equal(pubCfg.keySource, 'publishable');
  assert.equal(pubCfg.anonKey, 'sb_publishable_test_123');

  const anonCfg = getSupabaseClientConfig({
    VITE_SUPABASE_URL: 'https://demo-mumbai.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'legacy_anon_456',
  });
  assert.equal(anonCfg.configured, true);
  assert.equal(anonCfg.keySource, 'anon');
  assert.equal(anonCfg.anonKey, 'legacy_anon_456');

  const badUrlCfg = getSupabaseClientConfig({
    VITE_SUPABASE_URL: 'not-a-valid-url',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_123',
  });
  assert.equal(badUrlCfg.configured, false);
  assert.equal(badUrlCfg.urlValid, false);

  const pathStrippedCfg = getSupabaseClientConfig({
    VITE_SUPABASE_URL: 'https://demo-mumbai.supabase.co/rest/v1/',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_123',
  });
  assert.equal(pathStrippedCfg.configured, true);
  assert.equal(pathStrippedCfg.url, 'https://demo-mumbai.supabase.co');
  assert.equal(pathStrippedCfg.strippedExtraPath, true);
  assert.equal(normalizeSupabaseProjectUrl('https://demo-mumbai.supabase.co').strippedExtraPath, false);

  const [resList, reqList, favList, revList, notifList, profRes, bookList] = await Promise.all([
    resourcesService.listActive(),
    requestsService.listAll(),
    favoritesService.listIds('user-maya'),
    reviewsService.listForResource('res-camera-xt4'),
    notificationsService.listForUser('user-maya'),
    profilesService.getPublicById('user-maya'),
    bookingsService.listForUser('user-maya'),
  ]);

  for (const result of [resList, reqList, favList, revList, notifList, profRes, bookList]) {
    assert.equal(result.ok, false);
    assert.equal(result.data, null);
    assert.ok(result.error && result.error.includes('Demo Mode'));
  }

  assert.ok(
    formatSupabaseAuthError('Email not confirmed', 'Fallback').includes('Resend confirmation email')
  );
  assert.equal(isValidIsoDateString('2026-12-15'), true);
  assert.equal(isValidIsoDateString('2026-02-30'), false);
  assert.equal(isValidIsoDateString('not-a-date'), false);
  assert.equal(isSafeMediaUrl('https://example.com/photo.jpg'), true);
  assert.equal(isSafeMediaUrl('svg:electronics'), true);
  assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
});

test('Resource and request endpoints validate inverted date ranges, durations, and unsafe URLs', async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const loginRes = await apiJson(baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'maya.lin@sharespace.demo' },
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.data.token as string;

    const badWindowRes = await apiJson(baseUrl, '/api/resources', {
      method: 'POST',
      token,
      body: {
        title: 'Tripod Kit',
        description: 'Carbon fiber tripod in great shape.',
        category: 'Cameras',
        generalLocation: 'North Campus',
        isFree: true,
        pricePerDay: 0,
        depositAmount: 0,
        minDurationDays: 1,
        maxDurationDays: 5,
        condition: 'Good',
        rules: '',
        handoverDetails: 'Library lobby',
        availableFrom: '2026-12-20',
        availableTo: '2026-12-10',
        blockedDates: [],
        images: ['svg:camera'],
      },
    });
    assert.equal(badWindowRes.status, 400);
    assert.ok(String(badWindowRes.data.error).includes('Available To'));

    const badReqRes = await apiJson(baseUrl, '/api/requests', {
      method: 'POST',
      token,
      body: {
        title: 'Need Portable Speaker',
        category: 'Electronics',
        description: 'Need a compact bluetooth speaker for a presentation.',
        generalLocation: 'North Campus',
        neededFrom: '2026-12-20',
        neededTo: '2026-12-15',
        maxBudgetPerDay: 15,
        wantsFreeOnly: false,
        preferredCondition: 'Good',
        urgency: 'This Week',
        additionalDetails: '',
      },
    });
    assert.equal(badReqRes.status, 400);
    assert.ok(String(badReqRes.data.error).includes('Needed To'));

    const createdValid = await apiJson(baseUrl, '/api/resources', {
      method: 'POST',
      token,
      body: {
        title: 'Audit Verification Tripod',
        description: 'Lightweight tripod for test verification.',
        category: 'Cameras',
        generalLocation: 'North Campus',
        isFree: true,
        pricePerDay: 0,
        depositAmount: 0,
        minDurationDays: 1,
        maxDurationDays: 5,
        condition: 'Good',
        rules: '',
        handoverDetails: 'Library lobby',
        availableFrom: '2026-12-01',
        availableTo: '2026-12-30',
        blockedDates: [],
        images: ['svg:camera'],
      },
    });
    assert.equal(createdValid.status, 201);
    const createdId = createdValid.data.resource.id as string;

    const patchBadImageRes = await apiJson(baseUrl, `/api/resources/${createdId}`, {
      method: 'PATCH',
      token,
      body: {
        title: 'Audit Verification Tripod',
        description: 'Lightweight tripod for test verification.',
        category: 'Cameras',
        generalLocation: 'North Campus',
        isFree: false,
        pricePerDay: 4,
        depositAmount: 20,
        minDurationDays: 1,
        maxDurationDays: 10,
        condition: 'Like New',
        rules: 'Return with quick-release plate',
        handoverDetails: 'Engineering library entrance',
        availableFrom: '2026-11-30',
        availableTo: '2027-06-30',
        blockedDates: [],
        images: ['javascript:alert(1)'],
      },
    });
    assert.equal(patchBadImageRes.status, 400);
    assert.ok(String(patchBadImageRes.data.error).includes('image'));

    const patchBadDurationRes = await apiJson(baseUrl, `/api/resources/${createdId}`, {
      method: 'PATCH',
      token,
      body: {
        title: 'Audit Verification Tripod',
        description: 'Lightweight tripod for test verification.',
        category: 'Cameras',
        generalLocation: 'North Campus',
        isFree: true,
        pricePerDay: 0,
        depositAmount: 0,
        minDurationDays: 7,
        maxDurationDays: 3,
        condition: 'Like New',
        rules: '',
        handoverDetails: 'Library lobby',
        availableFrom: '2026-12-01',
        availableTo: '2026-12-30',
        blockedDates: [],
        images: ['svg:camera'],
      },
    });
    assert.equal(patchBadDurationRes.status, 400);
    assert.ok(String(patchBadDurationRes.data.error).includes('Max duration'));

    await apiJson(baseUrl, `/api/resources/${createdId}`, {
      method: 'DELETE',
      token,
    });
  } finally {
    await close();
  }
});
