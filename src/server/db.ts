import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RESOURCE_CATEGORIES } from '../shared/types';
import {
  calculateReliabilityMetrics,
  calculateTrustSummary,
  normalizeConditionChecklist,
} from '../shared/bookingRules';
import type {
  Booking,
  BookingEvent,
  CommunityRequest,
  Conversation,
  ConversationMessage,
  ModerationLogEntry,
  NotificationItem,
  PlatformSettings,
  ReliabilityMetrics,
  ReportCategory,
  ResourceCategory,
  ResourceListing,
  RestrictionLevel,
  Review,
  SafetyReport,
  TrustSummary,
  UserProfile,
} from '../shared/types';

const LEGACY_DATA_DIR = path.resolve(process.cwd(), '.data');
export const DATA_DIR = path.resolve(process.env.SHARESPACE_DATA_DIR || LEGACY_DATA_DIR);
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = process.env.SHARESPACE_DB_PATH
  ? path.resolve(process.env.SHARESPACE_DB_PATH)
  : path.join(DATA_DIR, 'sharespace.db');
const DB_PARENT_DIR = path.dirname(DB_PATH);
if (!fs.existsSync(DB_PARENT_DIR)) {
  fs.mkdirSync(DB_PARENT_DIR, { recursive: true });
}

// One-time best-effort migration from the original local .data directory when
// a persistent data directory is first mounted. Never overwrite an existing DB.
const LEGACY_DB_PATH = path.join(LEGACY_DATA_DIR, 'sharespace.db');
if (
  DATA_DIR !== LEGACY_DATA_DIR &&
  !fs.existsSync(DB_PATH) &&
  fs.existsSync(LEGACY_DB_PATH)
) {
  for (const suffix of ['', '-wal', '-shm']) {
    const sourcePath = `${LEGACY_DB_PATH}${suffix}`;
    const targetPath = `${DB_PATH}${suffix}`;
    if (fs.existsSync(sourcePath) && !fs.existsSync(targetPath)) {
      fs.copyFileSync(sourcePath, targetPath, fs.constants.COPYFILE_EXCL);
    }
  }

  const legacyUploadsDir = path.join(LEGACY_DATA_DIR, 'uploads');
  const persistentUploadsDir = path.join(DATA_DIR, 'uploads');
  if (fs.existsSync(legacyUploadsDir) && !fs.existsSync(persistentUploadsDir)) {
    fs.cpSync(legacyUploadsDir, persistentUploadsDir, { recursive: true, force: false });
  }

  console.info('SHARESPACE migrated legacy local data into the configured persistent directory.');
}

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, originalHash] = stored.split(':');
  if (!salt || !originalHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(originalHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT UNIQUE NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      city_area TEXT NOT NULL DEFAULT '',
      avatar_url TEXT,
      preferred_categories TEXT NOT NULL DEFAULT '[]',
      email_verified INTEGER NOT NULL DEFAULT 0,
      identity_verified INTEGER NOT NULL DEFAULT 0,
      show_activity_publicly INTEGER NOT NULL DEFAULT 1,
      allow_request_alerts INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      is_suspended INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_roles (
      user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'moderator')),
      granted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_verifications (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL REFERENCES categories(name),
      general_location TEXT NOT NULL,
      is_free INTEGER NOT NULL DEFAULT 0,
      price_per_day REAL NOT NULL DEFAULT 0 CHECK (price_per_day >= 0),
      deposit_amount REAL NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
      min_duration_days INTEGER NOT NULL DEFAULT 1 CHECK (min_duration_days >= 1),
      max_duration_days INTEGER NOT NULL DEFAULT 14,
      condition TEXT NOT NULL CHECK (condition IN ('New', 'Like New', 'Good', 'Fair')),
      rules TEXT NOT NULL DEFAULT '',
      handover_details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived', 'removed')),
      view_count INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_resources_owner ON resources(owner_id);
    CREATE INDEX IF NOT EXISTS idx_resources_category_status ON resources(category, status);

    CREATE TABLE IF NOT EXISTS resource_images (
      id TEXT PRIMARY KEY,
      resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS resource_availability (
      id TEXT PRIMARY KEY,
      resource_id TEXT UNIQUE NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      available_from TEXT NOT NULL,
      available_to TEXT NOT NULL,
      blocked_dates TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL REFERENCES categories(name),
      description TEXT NOT NULL,
      general_location TEXT NOT NULL,
      needed_from TEXT NOT NULL,
      needed_to TEXT NOT NULL,
      max_budget_per_day REAL NOT NULL DEFAULT 0,
      wants_free_only INTEGER NOT NULL DEFAULT 0,
      preferred_condition TEXT NOT NULL DEFAULT 'Good',
      urgency TEXT NOT NULL DEFAULT 'Flexible' CHECK (urgency IN ('Flexible', 'This Week', 'Urgent')),
      additional_details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Matching', 'Matched', 'Fulfilled', 'Cancelled')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      borrower_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      total_days INTEGER NOT NULL CHECK (total_days >= 1),
      estimated_total REAL NOT NULL DEFAULT 0,
      deposit_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN (
        'Pending', 'Accepted', 'Declined', 'Cancelled',
        'Handover Pending', 'Active', 'Return Pending', 'Completed', 'Disputed'
      )),
      purpose_note TEXT NOT NULL DEFAULT '',
      handover_borrower_confirmed INTEGER NOT NULL DEFAULT 0,
      handover_owner_confirmed INTEGER NOT NULL DEFAULT 0,
      return_borrower_confirmed INTEGER NOT NULL DEFAULT 0,
      return_owner_confirmed INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (borrower_id <> owner_id)
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_resource ON bookings(resource_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_borrower ON bookings(borrower_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_owner ON bookings(owner_id);

    CREATE TABLE IF NOT EXISTS booking_events (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL,
      resource_id TEXT REFERENCES resources(id) ON DELETE SET NULL,
      participant_a TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      participant_b TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, resource_id)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      booking_id TEXT UNIQUE NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      reviewer_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      reviewee_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL,
      owner_response TEXT,
      is_reported INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (reviewer_id <> reviewee_id)
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('user', 'listing', 'review', 'dispute')),
      target_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved', 'dismissed')),
      admin_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_view TEXT,
      link_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_blocks (
      blocker_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      blocked_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (blocker_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS verification_records (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      verification_type TEXT NOT NULL CHECK (verification_type IN ('email', 'campus_id', 'government_id')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
      verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS phone_verifications (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      phone_last4 TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS moderation_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      actor_name TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      commission_percent REAL NOT NULL DEFAULT 0,
      featured_listing_fee REAL NOT NULL DEFAULT 0,
      business_plan_monthly REAL NOT NULL DEFAULT 0,
      institutional_annual REAL NOT NULL DEFAULT 0,
      payments_enabled INTEGER NOT NULL DEFAULT 0,
      maintenance_notice TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      razorpay_order_id TEXT NOT NULL UNIQUE,
      razorpay_payment_id TEXT UNIQUE,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      currency TEXT NOT NULL DEFAULT 'INR',
      plan TEXT NOT NULL CHECK (plan = 'featured_listing_7d'),
      status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      paid_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_payment_orders_resource ON payment_orders(resource_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS paid_listing_entitlements (
      id TEXT PRIMARY KEY,
      resource_id TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      order_id TEXT NOT NULL UNIQUE,
      starts_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_paid_listing_entitlements_active
      ON paid_listing_entitlements(status, expires_at);

    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      event_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      processed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS early_access_signups (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      city_area TEXT NOT NULL,
      interest TEXT NOT NULL CHECK (interest IN ('borrow', 'lend', 'both', 'institution')),
      consented_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_early_access_signups_created
      ON early_access_signups(created_at DESC);
  `);

  // Safe idempotent column migrations for existing SQLite databases
  const ensureColumn = (table: string, column: string, definition: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };

  ensureColumn('profiles', 'phone_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('profiles', 'phone_last4', 'TEXT');
  ensureColumn('profiles', 'restriction_level', "TEXT NOT NULL DEFAULT 'none'");
  ensureColumn('bookings', 'condition_checklist', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('bookings', 'handover_photos', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('bookings', 'return_photos', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('reports', 'category', "TEXT NOT NULL DEFAULT 'suspicious_listing'");
  ensureColumn('reports', 'evidence_urls', "TEXT NOT NULL DEFAULT '[]'");

  // Never present simulated/demo accounts as externally KYC identity-verified
  db.exec(`UPDATE profiles SET identity_verified = 0 WHERE is_demo = 1`);

  const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  if (catCount === 0) {
    const insertCat = db.prepare(
      'INSERT INTO categories (slug, name, description, sort_order) VALUES (?, ?, ?, ?)'
    );
    RESOURCE_CATEGORIES.forEach((name, idx) => {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      insertCat.run(slug, name, `${name} shared within your local community`, idx + 1);
    });
  }

  const settingsCount = (
    db.prepare('SELECT COUNT(*) as c FROM platform_settings').get() as { c: number }
  ).c;
  if (settingsCount === 0) {
    db.prepare(
      `INSERT INTO platform_settings (id, commission_percent, featured_listing_fee, business_plan_monthly, institutional_annual, payments_enabled, maintenance_notice)
       VALUES (1, 5, 4, 29, 490, 0, '')`
    ).run();
  }

  const profileCount = (db.prepare('SELECT COUNT(*) as c FROM profiles').get() as { c: number }).c;
  if (profileCount === 0) {
    seedDemoData();
  }
}

function seedDemoData(): void {
  const demoPassHash = hashPassword('DemoShare2026!');

  const users = [
    {
      id: 'user-maya',
      email: 'maya.lin@sharespace.demo',
      username: 'mayalin',
      displayName: 'Maya Lin',
      bio: 'Architecture graduate student sharing drafting gear and borrowing camera rigs for site documentation.',
      cityArea: 'North Campus · University District',
      preferredCategories: JSON.stringify(['Cameras', 'Study Materials', 'Tools']),
      emailVerified: 1,
      identityVerified: 0,
    },
    {
      id: 'user-alex',
      email: 'alex.rivera@sharespace.demo',
      username: 'alexrivera',
      displayName: 'Alex Rivera',
      bio: 'Sound designer and weekend climber. Lending audio interfaces, optics, and trail gear between gigs.',
      cityArea: 'Downtown Arts District',
      preferredCategories: JSON.stringify(['Photography Equipment', 'Musical Instruments', 'Sports Equipment']),
      emailVerified: 1,
      identityVerified: 0,
    },
    {
      id: 'user-sam',
      email: 'sam.patel@sharespace.demo',
      username: 'sampatel',
      displayName: 'Sam Patel',
      bio: 'Mechanical engineering senior sharing textbooks, calculators, and workshop tools with fellow students.',
      cityArea: 'East Engineering Quad',
      preferredCategories: JSON.stringify(['Books', 'Calculators', 'Tools']),
      emailVerified: 1,
      identityVerified: 0,
    },
    {
      id: 'user-admin',
      email: 'admin@sharespace.demo',
      username: 'platform_admin',
      displayName: 'Jordan Vance',
      bio: 'Community safety and platform operations lead.',
      cityArea: 'Central Operations Hub',
      preferredCategories: JSON.stringify(['Workspace', 'Electronics']),
      emailVerified: 1,
      phoneVerified: 0,
      phoneLast4: null,
      identityVerified: 0,
    },
  ];

  const insertProfile = db.prepare(
    `INSERT INTO profiles (id, email, username, display_name, password_hash, bio, city_area, preferred_categories, email_verified, phone_verified, phone_last4, identity_verified, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  for (const u of users) {
    const isAlex = u.id === 'user-alex';
    insertProfile.run(
      u.id,
      u.email,
      u.username,
      u.displayName,
      demoPassHash,
      u.bio,
      u.cityArea,
      u.preferredCategories,
      u.emailVerified,
      isAlex ? 1 : 0,
      isAlex ? '4829' : null,
      0
    );
  }

  db.prepare(`INSERT INTO admin_roles (user_id, role) VALUES ('user-admin', 'admin')`).run();
  db.prepare(
    `INSERT INTO verification_records (id, user_id, verification_type, status, verified_at)
     VALUES ('ver-1', 'user-maya', 'email', 'verified', datetime('now')),
            ('ver-2', 'user-alex', 'email', 'verified', datetime('now')),
            ('ver-3', 'user-sam', 'email', 'verified', datetime('now'))`
  ).run();

  const resources = [
    {
      id: 'res-camera-xt4',
      ownerId: 'user-alex',
      title: 'Fujifilm X-T4 Mirrorless Camera + 35mm f/1.4 Kit',
      description: 'Clean mirrorless camera body with fast 35mm prime lens, two charged batteries, dual charger, and padded sling bag. Ideal for short films, campus events, or portfolio shoots.',
      category: 'Cameras',
      generalLocation: 'Downtown Arts District',
      isFree: 0,
      pricePerDay: 18,
      depositAmount: 60,
      minDurationDays: 1,
      maxDurationDays: 7,
      condition: 'Like New',
      rules: 'Keep lens cap on during transit. Do not expose to rain without weather cover. Format SD card before return.',
      handoverDetails: 'Public meetup at Arts District Coffee Atrium or Campus Library entrance.',
      image: '/src/assets/images/hero_camera_kit_1796048182128.jpg',
      viewCount: 84,
      isFeatured: 1,
    },
    {
      id: 'res-audio-rig',
      ownerId: 'user-alex',
      title: 'Condenser Vocal Mic, Audio Interface & Studio Headphones',
      description: 'Complete portable podcast and voiceover studio kit: large-diaphragm condenser mic, shock mount, 2-in/2-out USB-C interface, and open-back reference headphones.',
      category: 'Musical Instruments',
      generalLocation: 'Downtown Arts District',
      isFree: 0,
      pricePerDay: 14,
      depositAmount: 40,
      minDurationDays: 1,
      maxDurationDays: 10,
      condition: 'Like New',
      rules: 'Indoor use only. Coil XLR cables loosely after session.',
      handoverDetails: 'Lobby desk at Civic Media Co-op.',
      image: '/src/assets/images/item_audio_studio_1796048183003.jpg',
      viewCount: 53,
      isFeatured: 1,
    },
    {
      id: 'res-camping-pack',
      ownerId: 'user-alex',
      title: 'Ultralight Alpine Daypack, Titanium Stove & Trekking Poles',
      description: 'Weekend backcountry starter bundle: 32L weather-resistant pack, windproof titanium stove burner, titanium mug, and carbon folding trekking poles.',
      category: 'Sports Equipment',
      generalLocation: 'Westside Trailhead Hub',
      isFree: 0,
      pricePerDay: 10,
      depositAmount: 25,
      minDurationDays: 2,
      maxDurationDays: 7,
      condition: 'Good',
      rules: 'Brush dirt off trekking pole tips and dry pack before returning. Fuel canister not included.',
      handoverDetails: 'Westside Transit Plaza.',
      image: '/src/assets/images/item_camping_gear_1796048183831.jpg',
      viewCount: 41,
      isFeatured: 0,
    },
    {
      id: 'res-laser-projector',
      ownerId: 'user-maya',
      title: '4K Portable Laser Projector (1200 ANSI Lumens)',
      description: 'Compact architectural-grade portable projector with HDMI/USB-C input, auto keystone correction, and crisp lens optics for outdoor movie nights or studio critiques.',
      category: 'Electronics',
      generalLocation: 'North Campus',
      isFree: 0,
      pricePerDay: 15,
      depositAmount: 50,
      minDurationDays: 1,
      maxDurationDays: 5,
      condition: 'Like New',
      rules: 'Allow 5 minutes cool-down before packing into travel case.',
      handoverDetails: 'Architecture Hall front steps.',
      image: '/src/assets/images/item_projector_cinema_1796048183480.jpg',
      viewCount: 67,
      isFeatured: 1,
    },
    {
      id: 'res-drill-caliper',
      ownerId: 'user-sam',
      title: 'Brushless Cordless Drill Kit + Digital Vernier Caliper',
      description: '20V brushless drill/driver with two batteries, metric/imperial bit set, and precision stainless digital caliper for apartment builds or capstone prototypes.',
      category: 'Tools',
      generalLocation: 'East Engineering Quad',
      isFree: 1,
      pricePerDay: 0,
      depositAmount: 20,
      minDurationDays: 1,
      maxDurationDays: 5,
      condition: 'Good',
      rules: 'Free for neighbors and students. Return all drill bits to numbered slots.',
      handoverDetails: 'Engineering Makerspace lobby.',
      image: '/src/assets/images/item_tools_drill_1796048184523.jpg',
      viewCount: 92,
      isFeatured: 0,
    },
    {
      id: 'res-study-bundle',
      ownerId: 'user-sam',
      title: 'Engineering Textbooks + TI-84 Plus CE Graphing Calculator',
      description: 'Calculus, Thermodynamics, Materials Science, and Statics reference textbooks paired with a charged TI-84 Plus CE graphing calculator and 0.5mm drafting pencil.',
      category: 'Study Materials',
      generalLocation: 'East Engineering Quad',
      isFree: 1,
      pricePerDay: 0,
      depositAmount: 0,
      minDurationDays: 1,
      maxDurationDays: 21,
      condition: 'Good',
      rules: 'No pen highlighting inside textbooks. Keep calculator USB cable in pouch.',
      handoverDetails: 'Main Science Library courtyard.',
      image: '/src/assets/images/item_study_calc_1796048184555.jpg',
      viewCount: 118,
      isFeatured: 1,
    },
    {
      id: 'res-ti-calc',
      ownerId: 'user-maya',
      title: 'TI-Nspire CX II CAS Scientific Graphing Calculator',
      description: 'Full-color graphing calculator cleared for exam prep, engineering problem sets, and linear algebra labs.',
      category: 'Calculators',
      generalLocation: 'North Campus',
      isFree: 1,
      pricePerDay: 0,
      depositAmount: 0,
      minDurationDays: 1,
      maxDurationDays: 14,
      condition: 'Like New',
      rules: 'Reset memory before returning if used for personal notes.',
      handoverDetails: 'North Campus Student Union.',
      image: 'svg:calculator',
      viewCount: 39,
      isFeatured: 0,
    },
    {
      id: 'res-event-uplights',
      ownerId: 'user-alex',
      title: 'Warm Architectural String Lights & 6x Wireless Uplights',
      description: 'Weather-sealed ambient string lights (100ft) plus 6 battery-powered RGBWA uplights for community showcases, gallery nights, and student club events.',
      category: 'Event Decorations',
      generalLocation: 'Downtown Arts District',
      isFree: 0,
      pricePerDay: 12,
      depositAmount: 30,
      minDurationDays: 1,
      maxDurationDays: 4,
      condition: 'Good',
      rules: 'Recharge uplight case after event; wipe dust from cables.',
      handoverDetails: 'Arts District Loading Bay B.',
      image: 'svg:events',
      viewCount: 28,
      isFeatured: 0,
    },
    {
      id: 'res-studio-desk',
      ownerId: 'user-maya',
      title: 'Quiet Natural-Light Desk & 27" USB-C Monitor Day Pass',
      description: 'Dedicated quiet study and design desk near North Campus with ergonomic chair, 27-inch 4K monitor, and fast Wi-Fi for focused deep-work sessions.',
      category: 'Workspace',
      generalLocation: 'North Campus',
      isFree: 0,
      pricePerDay: 8,
      depositAmount: 0,
      minDurationDays: 1,
      maxDurationDays: 5,
      condition: 'New',
      rules: 'Quiet hours 9am–6pm. Covered drinks only near electronics.',
      handoverDetails: 'Shared Loft Suite 3B buzzer.',
      image: 'svg:workspace',
      viewCount: 44,
      isFeatured: 0,
    },
    {
      id: 'res-folding-table',
      ownerId: 'user-sam',
      title: '6ft Modular Folding Craft Table & 4 Stackable Stools',
      description: 'Lightweight anodized aluminum folding worktable and four minimalist stools for pop-up workshops, study groups, or weekend markets.',
      category: 'Furniture',
      generalLocation: 'East Engineering Quad',
      isFree: 1,
      pricePerDay: 0,
      depositAmount: 15,
      minDurationDays: 1,
      maxDurationDays: 3,
      condition: 'Good',
      rules: 'Fits in standard hatchback trunk. Wipe tabletop before fold.',
      handoverDetails: 'East Quad Ground Floor Patio.',
      image: 'svg:furniture',
      viewCount: 22,
      isFeatured: 0,
    },
  ];

  const insertResource = db.prepare(
    `INSERT INTO resources (id, owner_id, title, description, category, general_location, is_free, price_per_day, deposit_amount, min_duration_days, max_duration_days, condition, rules, handover_details, status, view_count, is_featured, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 1)`
  );
  const insertImage = db.prepare(
    `INSERT INTO resource_images (id, resource_id, image_url, sort_order) VALUES (?, ?, ?, 0)`
  );
  const insertAvail = db.prepare(
    `INSERT INTO resource_availability (id, resource_id, available_from, available_to, blocked_dates)
     VALUES (?, ?, '2026-11-30', '2027-06-30', '["2026-12-25"]')`
  );

  for (const r of resources) {
    insertResource.run(
      r.id,
      r.ownerId,
      r.title,
      r.description,
      r.category,
      r.generalLocation,
      r.isFree,
      r.pricePerDay,
      r.depositAmount,
      r.minDurationDays,
      r.maxDurationDays,
      r.condition,
      r.rules,
      r.handoverDetails,
      r.viewCount,
      r.isFeatured
    );
    insertImage.run(`img-${r.id}`, r.id, r.image);
    insertAvail.run(`avail-${r.id}`, r.id);
  }

  const requests = [
    {
      id: 'req-1',
      requesterId: 'user-maya',
      title: 'Mirrorless Camera Kit for Architecture Thesis Film',
      category: 'Cameras',
      description: 'Looking for a mirrorless camera with prime lens for 3 days of daylight site interviews.',
      generalLocation: 'Downtown Arts District',
      neededFrom: '2026-12-05',
      neededTo: '2026-12-07',
      maxBudgetPerDay: 22,
      wantsFreeOnly: 0,
      preferredCondition: 'Good',
      urgency: 'This Week',
      additionalDetails: 'Experience handling Fujifilm & Sony bodies.',
      status: 'Matching',
    },
    {
      id: 'req-2',
      requesterId: 'user-sam',
      title: 'Soldering Station & Oscilloscope for Weekend Lab',
      category: 'Electronics',
      description: 'Need a temperature-controlled soldering iron and portable oscilloscope for robotics club debugging.',
      generalLocation: 'East Engineering Quad',
      neededFrom: '2026-12-06',
      neededTo: '2026-12-08',
      maxBudgetPerDay: 10,
      wantsFreeOnly: 0,
      preferredCondition: 'Good',
      urgency: 'Urgent',
      additionalDetails: 'Can pick up anywhere near campus.',
      status: 'Open',
    },
    {
      id: 'req-3',
      requesterId: 'user-maya',
      title: 'Soldering Station & Hot Air Rework Tool',
      category: 'Electronics',
      description: 'Need SMD rework station for custom LED controller board.',
      generalLocation: 'North Campus',
      neededFrom: '2026-12-10',
      neededTo: '2026-12-12',
      maxBudgetPerDay: 8,
      wantsFreeOnly: 0,
      preferredCondition: 'Fair',
      urgency: 'This Week',
      additionalDetails: '',
      status: 'Open',
    },
    {
      id: 'req-4',
      requesterId: 'user-alex',
      title: 'Cordless Hammer Drill for Gallery Wall Anchors',
      category: 'Tools',
      description: 'Mounting 6 lightweight aluminum frames onto masonry wall for one afternoon.',
      generalLocation: 'East Engineering Quad',
      neededFrom: '2026-12-04',
      neededTo: '2026-12-05',
      maxBudgetPerDay: 15,
      wantsFreeOnly: 0,
      preferredCondition: 'Good',
      urgency: 'This Week',
      additionalDetails: '',
      status: 'Open',
    },
    {
      id: 'req-5',
      requesterId: 'user-sam',
      title: '3-Person Backcountry Tent & Sleeping Pads',
      category: 'Sports Equipment',
      description: 'Planning a winter ridge hike and hoping to borrow a lightweight 3-person tent.',
      generalLocation: 'Westside Trailhead Hub',
      neededFrom: '2026-12-12',
      neededTo: '2026-12-14',
      maxBudgetPerDay: 18,
      wantsFreeOnly: 0,
      preferredCondition: 'Good',
      urgency: 'Flexible',
      additionalDetails: '',
      status: 'Open',
    },
    {
      id: 'req-6',
      requesterId: 'user-maya',
      title: 'TI-84 Plus CE Calculator for Finals Week',
      category: 'Calculators',
      description: 'Need a graphing calculator for linear algebra and statistics exams.',
      generalLocation: 'North Campus',
      neededFrom: '2026-12-08',
      neededTo: '2026-12-15',
      maxBudgetPerDay: 0,
      wantsFreeOnly: 1,
      preferredCondition: 'Good',
      urgency: 'This Week',
      additionalDetails: '',
      status: 'Open',
    },
  ];

  const insertReq = db.prepare(
    `INSERT INTO requests (id, requester_id, title, category, description, general_location, needed_from, needed_to, max_budget_per_day, wants_free_only, preferred_condition, urgency, additional_details, status, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  for (const req of requests) {
    insertReq.run(
      req.id,
      req.requesterId,
      req.title,
      req.category,
      req.description,
      req.generalLocation,
      req.neededFrom,
      req.neededTo,
      req.maxBudgetPerDay,
      req.wantsFreeOnly,
      req.preferredCondition,
      req.urgency,
      req.additionalDetails,
      req.status
    );
  }

  // Bookings: 1 Completed (with review), 1 Pending, 1 Active
  db.prepare(
    `INSERT INTO bookings (id, resource_id, borrower_id, owner_id, start_date, end_date, total_days, estimated_total, deposit_amount, status, purpose_note, handover_borrower_confirmed, handover_owner_confirmed, return_borrower_confirmed, return_owner_confirmed, is_demo)
     VALUES
     ('book-completed-1', 'res-study-bundle', 'user-maya', 'user-sam', '2026-11-15', '2026-11-18', 4, 0, 0, 'Completed', 'Preparing midterm fluid mechanics review set', 1, 1, 1, 1, 1),
     ('book-pending-1', 'res-camera-xt4', 'user-maya', 'user-alex', '2026-12-05', '2026-12-07', 3, 54, 60, 'Pending', 'Recording neighborhood studio interviews for architecture thesis.', 0, 0, 0, 0, 1),
     ('book-active-1', 'res-laser-projector', 'user-sam', 'user-maya', '2026-11-29', '2026-12-01', 3, 45, 50, 'Active', 'Engineering club design critique showcase.', 1, 1, 0, 0, 1)`
  ).run();

  db.prepare(
    `INSERT INTO booking_events (id, booking_id, actor_id, event_type, note) VALUES
     ('ev-1', 'book-completed-1', 'user-maya', 'Booking Requested', 'Requested 4-day study bundle borrow'),
     ('ev-2', 'book-completed-1', 'user-sam', 'Booking Accepted', 'Accepted request for Science Library pickup'),
     ('ev-3', 'book-completed-1', 'user-sam', 'Handover Confirmed', 'Handed over textbooks and calculator'),
     ('ev-4', 'book-completed-1', 'user-sam', 'Return Confirmed', 'Returned in clean condition'),
     ('ev-5', 'book-pending-1', 'user-maya', 'Booking Requested', 'Waiting for owner response'),
     ('ev-6', 'book-active-1', 'user-sam', 'Booking Requested', 'Requested 3-day projector rental'),
     ('ev-7', 'book-active-1', 'user-maya', 'Booking Accepted', 'Approved for Architecture Hall pickup'),
     ('ev-8', 'book-active-1', 'user-maya', 'Handover Confirmed', 'Both parties confirmed pickup')`
  ).run();

  db.prepare(
    `INSERT INTO reviews (id, booking_id, resource_id, reviewer_id, reviewee_id, rating, comment)
     VALUES ('rev-1', 'book-completed-1', 'res-study-bundle', 'user-maya', 'user-sam', 5, 'Books were spotless and the calculator came fully charged. Smooth courtyard pickup.')`
  ).run();

  db.prepare(
    `INSERT INTO conversations (id, booking_id, resource_id, participant_a, participant_b)
     VALUES ('conv-1', 'book-pending-1', 'res-camera-xt4', 'user-maya', 'user-alex')`
  ).run();

  db.prepare(
    `INSERT INTO messages (id, conversation_id, sender_id, body, is_read) VALUES
     ('msg-1', 'conv-1', 'user-maya', 'Hi Alex, does the X-T4 kit include an ND filter or just the 35mm prime?', 1),
     ('msg-2', 'conv-1', 'user-alex', 'Hi Maya! It comes with the 35mm prime, lens hood, and two batteries. Happy to meet at the Library atrium Friday morning if that works.', 0)`
  ).run();

  db.prepare(
    `INSERT INTO favorites (user_id, resource_id) VALUES
     ('user-maya', 'res-camera-xt4'),
     ('user-maya', 'res-drill-caliper')`
  ).run();

  db.prepare(
    `INSERT INTO notifications (id, user_id, type, title, body, link_view, link_id, is_read) VALUES
     ('notif-1', 'user-maya', 'new_message', 'New message from Alex Rivera', 'Alex replied about Fujifilm X-T4 Mirrorless Camera.', 'messages', 'conv-1', 0),
     ('notif-2', 'user-maya', 'request_match', '92% match found for your Camera request', 'Fujifilm X-T4 Mirrorless Camera matches your dates and budget.', 'requests', 'req-1', 0),
     ('notif-3', 'user-alex', 'booking_request', 'New booking request from Maya Lin', 'Maya requested Fujifilm X-T4 for Dec 5 – Dec 7.', 'bookings', 'book-pending-1', 0)`
  ).run();

  db.prepare(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, category, reason, details, evidence_urls, status)
     VALUES ('rep-demo-1', 'user-sam', 'listing', 'res-event-uplights', 'misleading_info', 'Clarify deposit terms (Demo Sample)', 'Sample moderation item to demonstrate Admin review queue.', '[]', 'open')`
  ).run();

  db.prepare(
    `INSERT INTO moderation_logs (id, actor_id, actor_name, action_type, target_type, target_id, summary)
     VALUES ('mod-demo-1', 'user-admin', 'Jordan Vance', 'queue_initialized', 'system', 'moderation', 'Demo safety moderation queue initialized for local review testing.')`
  ).run();
}

// ---------- Data Access Helpers ----------

export function mapUserProfile(row: Record<string, unknown>, isAdmin: boolean): UserProfile {
  const isSuspended = Boolean(row.is_suspended);
  const rawRestriction = String(row.restriction_level || 'none') as RestrictionLevel;
  const restrictionLevel: RestrictionLevel = isSuspended ? 'suspended' : rawRestriction;

  return {
    id: String(row.id),
    email: String(row.email),
    username: String(row.username),
    displayName: String(row.display_name),
    bio: String(row.bio || ''),
    cityArea: String(row.city_area || ''),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    preferredCategories: JSON.parse(String(row.preferred_categories || '[]')) as ResourceCategory[],
    emailVerified: Boolean(row.email_verified),
    phoneVerified: Boolean(row.phone_verified),
    phoneLast4: row.phone_last4 ? String(row.phone_last4) : null,
    identityVerified: Boolean(row.identity_verified),
    restrictionLevel,
    role: isAdmin ? 'admin' : 'member',
    isDemo: Boolean(row.is_demo),
    showActivityPublicly: Boolean(row.show_activity_publicly),
    allowRequestAlerts: Boolean(row.allow_request_alerts),
    createdAt: String(row.created_at),
  };
}

export function isUserAdmin(userId: string): boolean {
  const row = db.prepare('SELECT role FROM admin_roles WHERE user_id = ?').get(userId) as
    | { role: string }
    | undefined;
  return Boolean(row && (row.role === 'admin' || row.role === 'moderator'));
}

export function getUserReliability(userId: string): ReliabilityMetrics {
  const completed = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM bookings WHERE (owner_id = ? OR borrower_id = ?) AND status = 'Completed'`
      )
      .get(userId, userId) as { c: number }
  ).c;

  const cancellations = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM bookings WHERE (owner_id = ? OR borrower_id = ?) AND status = 'Cancelled'`
      )
      .get(userId, userId) as { c: number }
  ).c;

  const reviewStats = db
    .prepare(`SELECT COUNT(*) as c, AVG(rating) as avg_rating FROM reviews WHERE reviewee_id = ?`)
    .get(userId) as { c: number; avg_rating: number | null };

  const upheldReports = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM reports WHERE target_type = 'user' AND target_id = ? AND status = 'resolved'`
      )
      .get(userId) as { c: number }
  ).c;

  return calculateReliabilityMetrics({
    completedBookings: completed,
    verifiedReviewsCount: reviewStats.c || 0,
    averageRating: reviewStats.avg_rating !== null ? Number(reviewStats.avg_rating) : null,
    cancellationsCount: cancellations,
    resolvedReportsAgainst: upheldReports,
  });
}

export function getUserTrustSummary(userId: string): TrustSummary | null {
  const profile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!profile) return null;

  const completed = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM bookings WHERE (owner_id = ? OR borrower_id = ?) AND status = 'Completed'`
      )
      .get(userId, userId) as { c: number }
  ).c;

  const totalBookingsCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM bookings WHERE owner_id = ? OR borrower_id = ?`)
      .get(userId, userId) as { c: number }
  ).c;

  const cancellations = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM bookings WHERE (owner_id = ? OR borrower_id = ?) AND status = 'Cancelled'`
      )
      .get(userId, userId) as { c: number }
  ).c;

  const onTimeConfirmationsCount = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM bookings
         WHERE (owner_id = ? AND handover_owner_confirmed = 1 AND return_owner_confirmed = 1)
            OR (borrower_id = ? AND handover_borrower_confirmed = 1 AND return_borrower_confirmed = 1)`
      )
      .get(userId, userId) as { c: number }
  ).c;

  const reviewStats = db
    .prepare(`SELECT COUNT(*) as c, AVG(rating) as avg_rating FROM reviews WHERE reviewee_id = ?`)
    .get(userId) as { c: number; avg_rating: number | null };

  const upheldReports = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM reports WHERE target_type = 'user' AND target_id = ? AND status = 'resolved'`
      )
      .get(userId) as { c: number }
  ).c;

  return calculateTrustSummary({
    createdAt: String(profile.created_at),
    completedBookings: completed,
    totalBookingsCount,
    verifiedReviewsCount: reviewStats.c || 0,
    averageRating: reviewStats.avg_rating !== null ? Number(reviewStats.avg_rating) : null,
    cancellationsCount: cancellations,
    resolvedReportsAgainst: upheldReports,
    onTimeConfirmationsCount,
    emailVerified: Boolean(profile.email_verified),
    phoneVerified: Boolean(profile.phone_verified),
    identityVerified: Boolean(profile.identity_verified),
    isDemoProfile: Boolean(profile.is_demo),
  });
}

export function listResources(opts?: { includeAllStatuses?: boolean; ownerId?: string }): ResourceListing[] {
  const whereClauses: string[] = [];
  const params: (string | number)[] = [];

  if (!opts?.includeAllStatuses) {
    whereClauses.push(`r.status = 'active'`);
  }
  if (opts?.ownerId) {
    whereClauses.push(`r.owner_id = ?`);
    params.push(opts.ownerId);
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT r.*, p.display_name as owner_name, p.username as owner_username, p.avatar_url as owner_avatar_url,
              p.email_verified as owner_email_verified, p.phone_verified as owner_phone_verified,
              p.identity_verified as owner_identity_verified, p.is_demo as owner_is_demo,
              ra.available_from, ra.available_to, ra.blocked_dates
       FROM resources r
       JOIN profiles p ON p.id = r.owner_id
       LEFT JOIN resource_availability ra ON ra.resource_id = r.id
       ${whereSql}
       ORDER BY r.is_featured DESC, r.created_at DESC`
    )
    .all(...params) as Record<string, unknown>[];

  const imageStmt = db.prepare(
    'SELECT image_url FROM resource_images WHERE resource_id = ? ORDER BY sort_order ASC'
  );

  return rows.map((row) => {
    const imgs = (imageStmt.all(String(row.id)) as { image_url: string }[]).map((i) => i.image_url);
    return {
      id: String(row.id),
      ownerId: String(row.owner_id),
      ownerName: String(row.owner_name),
      ownerUsername: String(row.owner_username),
      ownerAvatarUrl: row.owner_avatar_url ? String(row.owner_avatar_url) : null,
      ownerEmailVerified: Boolean(row.owner_email_verified),
      ownerPhoneVerified: Boolean(row.owner_phone_verified),
      ownerIdentityVerified: Boolean(row.owner_identity_verified),
      ownerIsDemo: Boolean(row.owner_is_demo),
      ownerReliability: getUserReliability(String(row.owner_id)),
      title: String(row.title),
      description: String(row.description),
      category: String(row.category) as ResourceCategory,
      images: imgs.length ? imgs : ['svg:other'],
      generalLocation: String(row.general_location),
      isFree: Boolean(row.is_free),
      pricePerDay: Number(row.price_per_day),
      depositAmount: Number(row.deposit_amount),
      minDurationDays: Number(row.min_duration_days),
      maxDurationDays: Number(row.max_duration_days),
      condition: String(row.condition) as ResourceListing['condition'],
      rules: String(row.rules || ''),
      handoverDetails: String(row.handover_details || ''),
      availableFrom: String(row.available_from || '2026-11-30'),
      availableTo: String(row.available_to || '2027-06-30'),
      blockedDates: JSON.parse(String(row.blocked_dates || '[]')) as string[],
      status: String(row.status) as ResourceListing['status'],
      viewCount: Number(row.view_count),
      isFeatured: Boolean(row.is_featured),
      isDemo: Boolean(row.is_demo),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  });
}

export function getResourceById(id: string): ResourceListing | null {
  const row = db
    .prepare(
      `SELECT r.*, p.display_name as owner_name, p.username as owner_username, p.avatar_url as owner_avatar_url,
              p.email_verified as owner_email_verified, p.phone_verified as owner_phone_verified,
              p.identity_verified as owner_identity_verified, p.is_demo as owner_is_demo,
              ra.available_from, ra.available_to, ra.blocked_dates
       FROM resources r
       JOIN profiles p ON p.id = r.owner_id
       LEFT JOIN resource_availability ra ON ra.resource_id = r.id
       WHERE r.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  if (!row) return null;
  const imgs = (
    db
      .prepare('SELECT image_url FROM resource_images WHERE resource_id = ? ORDER BY sort_order ASC')
      .all(id) as { image_url: string }[]
  ).map((i) => i.image_url);

  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    ownerName: String(row.owner_name),
    ownerUsername: String(row.owner_username),
    ownerAvatarUrl: row.owner_avatar_url ? String(row.owner_avatar_url) : null,
    ownerEmailVerified: Boolean(row.owner_email_verified),
    ownerPhoneVerified: Boolean(row.owner_phone_verified),
    ownerIdentityVerified: Boolean(row.owner_identity_verified),
    ownerIsDemo: Boolean(row.owner_is_demo),
    ownerReliability: getUserReliability(String(row.owner_id)),
    title: String(row.title),
    description: String(row.description),
    category: String(row.category) as ResourceCategory,
    images: imgs.length ? imgs : ['svg:other'],
    generalLocation: String(row.general_location),
    isFree: Boolean(row.is_free),
    pricePerDay: Number(row.price_per_day),
    depositAmount: Number(row.deposit_amount),
    minDurationDays: Number(row.min_duration_days),
    maxDurationDays: Number(row.max_duration_days),
    condition: String(row.condition) as ResourceListing['condition'],
    rules: String(row.rules || ''),
    handoverDetails: String(row.handover_details || ''),
    availableFrom: String(row.available_from || '2026-11-30'),
    availableTo: String(row.available_to || '2027-06-30'),
    blockedDates: JSON.parse(String(row.blocked_dates || '[]')) as string[],
    status: String(row.status) as ResourceListing['status'],
    viewCount: Number(row.view_count),
    isFeatured: Boolean(row.is_featured),
    isDemo: Boolean(row.is_demo),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listRequests(): CommunityRequest[] {
  const rows = db
    .prepare(
      `SELECT req.*, p.display_name as requester_name, p.username as requester_username
       FROM requests req
       JOIN profiles p ON p.id = req.requester_id
       ORDER BY req.created_at DESC`
    )
    .all() as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    requesterId: String(r.requester_id),
    requesterName: String(r.requester_name),
    requesterUsername: String(r.requester_username),
    title: String(r.title),
    category: String(r.category) as ResourceCategory,
    description: String(r.description),
    generalLocation: String(r.general_location),
    neededFrom: String(r.needed_from),
    neededTo: String(r.needed_to),
    maxBudgetPerDay: Number(r.max_budget_per_day),
    wantsFreeOnly: Boolean(r.wants_free_only),
    preferredCondition: String(r.preferred_condition) as CommunityRequest['preferredCondition'],
    urgency: String(r.urgency) as CommunityRequest['urgency'],
    additionalDetails: String(r.additional_details || ''),
    status: String(r.status) as CommunityRequest['status'],
    isDemo: Boolean(r.is_demo),
    createdAt: String(r.created_at),
  }));
}

export function listBookingsForUser(userId: string): Booking[] {
  const rows = db
    .prepare(
      `SELECT b.*, res.title as resource_title, res.general_location as resource_location,
              pb.display_name as borrower_name, po.display_name as owner_name,
              (SELECT image_url FROM resource_images WHERE resource_id = res.id ORDER BY sort_order ASC LIMIT 1) as resource_image
       FROM bookings b
       JOIN resources res ON res.id = b.resource_id
       JOIN profiles pb ON pb.id = b.borrower_id
       JOIN profiles po ON po.id = b.owner_id
       WHERE b.borrower_id = ? OR b.owner_id = ?
       ORDER BY b.created_at DESC`
    )
    .all(userId, userId) as Record<string, unknown>[];

  const eventStmt = db.prepare(
    `SELECT be.*, p.display_name as actor_name
     FROM booking_events be
     JOIN profiles p ON p.id = be.actor_id
     WHERE be.booking_id = ?
     ORDER BY be.created_at ASC`
  );

  const reviewStmt = db.prepare(
    'SELECT id, rating, comment, owner_response, created_at FROM reviews WHERE booking_id = ?'
  );

  return rows.map((row) => {
    const events = (eventStmt.all(String(row.id)) as Record<string, unknown>[]).map(
      (ev): BookingEvent => ({
        id: String(ev.id),
        bookingId: String(ev.booking_id),
        actorId: String(ev.actor_id),
        actorName: String(ev.actor_name),
        eventType: String(ev.event_type),
        note: String(ev.note || ''),
        createdAt: String(ev.created_at),
      })
    );

    const revRow = reviewStmt.get(String(row.id)) as Record<string, unknown> | undefined;

    return {
      id: String(row.id),
      resourceId: String(row.resource_id),
      resourceTitle: String(row.resource_title),
      resourceImage: row.resource_image ? String(row.resource_image) : undefined,
      resourceLocation: String(row.resource_location),
      borrowerId: String(row.borrower_id),
      borrowerName: String(row.borrower_name),
      ownerId: String(row.owner_id),
      ownerName: String(row.owner_name),
      startDate: String(row.start_date),
      endDate: String(row.end_date),
      totalDays: Number(row.total_days),
      estimatedTotal: Number(row.estimated_total),
      depositAmount: Number(row.deposit_amount),
      status: String(row.status) as Booking['status'],
      purposeNote: String(row.purpose_note || ''),
      handoverBorrowerConfirmed: Boolean(row.handover_borrower_confirmed),
      handoverOwnerConfirmed: Boolean(row.handover_owner_confirmed),
      returnBorrowerConfirmed: Boolean(row.return_borrower_confirmed),
      returnOwnerConfirmed: Boolean(row.return_owner_confirmed),
      conditionChecklist: normalizeConditionChecklist(
        JSON.parse(String(row.condition_checklist || '{}'))
      ),
      handoverPhotos: JSON.parse(String(row.handover_photos || '[]')) as string[],
      returnPhotos: JSON.parse(String(row.return_photos || '[]')) as string[],
      isDemo: Boolean(row.is_demo),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      events,
      existingReview: revRow
        ? {
            id: String(revRow.id),
            rating: Number(revRow.rating),
            comment: String(revRow.comment),
            ownerResponse: revRow.owner_response ? String(revRow.owner_response) : null,
            createdAt: String(revRow.created_at),
          }
        : null,
    };
  });
}

export function listConversationsForUser(userId: string): Conversation[] {
  const rows = db
    .prepare(
      `SELECT c.*, r.title as resource_title
       FROM conversations c
       LEFT JOIN resources r ON r.id = c.resource_id
       WHERE c.participant_a = ? OR c.participant_b = ?
       ORDER BY c.created_at DESC`
    )
    .all(userId, userId) as Record<string, unknown>[];

  return rows.map((row) => {
    const a = String(row.participant_a);
    const b = String(row.participant_b);
    const otherId = a === userId ? b : a;
    const other = db
      .prepare('SELECT display_name, username FROM profiles WHERE id = ?')
      .get(otherId) as { display_name: string; username: string } | undefined;
    const lastMsg = db
      .prepare(
        'SELECT body, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(String(row.id)) as { body: string; created_at: string } | undefined;
    const unread = (
      db
        .prepare(
          'SELECT COUNT(*) as c FROM messages WHERE conversation_id = ? AND sender_id <> ? AND is_read = 0'
        )
        .get(String(row.id), userId) as { c: number }
    ).c;

    return {
      id: String(row.id),
      bookingId: row.booking_id ? String(row.booking_id) : null,
      resourceId: row.resource_id ? String(row.resource_id) : null,
      resourceTitle: row.resource_title ? String(row.resource_title) : undefined,
      participantA: a,
      participantB: b,
      otherPartyId: otherId,
      otherPartyName: other?.display_name || 'Community Member',
      otherPartyUsername: other?.username || 'member',
      lastMessage: lastMsg?.body || null,
      lastMessageAt: lastMsg?.created_at || null,
      unreadCount: unread,
    };
  });
}

export function listMessages(conversationId: string): ConversationMessage[] {
  const rows = db
    .prepare(
      `SELECT m.*, p.display_name as sender_name
       FROM messages m
       JOIN profiles p ON p.id = m.sender_id
       WHERE m.conversation_id = ?
       ORDER BY m.created_at ASC`
    )
    .all(conversationId) as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    conversationId: String(r.conversation_id),
    senderId: String(r.sender_id),
    senderName: String(r.sender_name),
    body: String(r.body),
    isRead: Boolean(r.is_read),
    createdAt: String(r.created_at),
  }));
}

export function listReviewsForResource(resourceId: string): Review[] {
  const rows = db
    .prepare(
      `SELECT rev.*, p.display_name as reviewer_name, res.title as resource_title
       FROM reviews rev
       JOIN profiles p ON p.id = rev.reviewer_id
       JOIN resources res ON res.id = rev.resource_id
       WHERE rev.resource_id = ?
       ORDER BY rev.created_at DESC`
    )
    .all(resourceId) as Record<string, unknown>[];

  return rows.map((r) => ({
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
  }));
}

export function listNotificationsForUser(userId: string): NotificationItem[] {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(userId) as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    type: String(r.type) as NotificationItem['type'],
    title: String(r.title),
    body: String(r.body),
    linkView: r.link_view ? String(r.link_view) : undefined,
    linkId: r.link_id ? String(r.link_id) : undefined,
    isRead: Boolean(r.is_read),
    createdAt: String(r.created_at),
  }));
}

export function createNotification(params: {
  userId: string;
  type: NotificationItem['type'];
  title: string;
  body: string;
  linkView?: string;
  linkId?: string;
}): void {
  db.prepare(
    `INSERT INTO notifications (id, user_id, type, title, body, link_view, link_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `notif-${crypto.randomUUID()}`,
    params.userId,
    params.type,
    params.title,
    params.body,
    params.linkView || null,
    params.linkId || null
  );
}

export function getPlatformSettings(): PlatformSettings {
  const row = db.prepare('SELECT * FROM platform_settings WHERE id = 1').get() as Record<
    string,
    unknown
  >;
  return {
    commissionPercent: Number(row.commission_percent),
    featuredListingFee: Number(row.featured_listing_fee),
    businessPlanMonthly: Number(row.business_plan_monthly),
    institutionalAnnual: Number(row.institutional_annual),
    paymentsEnabled: Boolean(row.payments_enabled),
    maintenanceNotice: String(row.maintenance_notice || ''),
  };
}

export function listReports(): SafetyReport[] {
  const rows = db
    .prepare(
      `SELECT r.*, p.display_name as reporter_name
       FROM reports r
       JOIN profiles p ON p.id = r.reporter_id
       ORDER BY r.created_at DESC`
    )
    .all() as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    reporterId: String(r.reporter_id),
    reporterName: String(r.reporter_name),
    targetType: String(r.target_type) as SafetyReport['targetType'],
    targetId: String(r.target_id),
    category: (r.category ? String(r.category) : 'suspicious_listing') as ReportCategory,
    reason: String(r.reason),
    details: String(r.details || ''),
    evidenceUrls: JSON.parse(String(r.evidence_urls || '[]')) as string[],
    status: String(r.status) as SafetyReport['status'],
    adminNotes: r.admin_notes ? String(r.admin_notes) : null,
    createdAt: String(r.created_at),
  }));
}

export function recordModerationLog(params: {
  actorId: string;
  actorName: string;
  actionType: string;
  targetType: string;
  targetId: string;
  summary: string;
}): void {
  db.prepare(
    `INSERT INTO moderation_logs (id, actor_id, actor_name, action_type, target_type, target_id, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `mod-${crypto.randomUUID()}`,
    params.actorId,
    params.actorName,
    params.actionType,
    params.targetType,
    params.targetId,
    params.summary
  );
}

export function listModerationLogs(): ModerationLogEntry[] {
  const rows = db
    .prepare('SELECT * FROM moderation_logs ORDER BY created_at DESC LIMIT 80')
    .all() as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    actorId: String(r.actor_id),
    actorName: String(r.actor_name),
    actionType: String(r.action_type),
    targetType: String(r.target_type),
    targetId: String(r.target_id),
    summary: String(r.summary),
    createdAt: String(r.created_at),
  }));
}

