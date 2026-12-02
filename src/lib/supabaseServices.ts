import type { SupabaseClient, User as SupabaseAuthUser } from '@supabase/supabase-js';
import { getSupabaseClient } from './supabase';
import {
  calculateReliabilityMetrics,
  calculateTrustSummary,
  canPerformBookingAction,
  hasBookingConflict,
  isSafeMediaUrl,
  isValidIsoDateString,
  isWithinAvailabilityWindow,
  normalizeConditionChecklist,
  validateListingSafety,
} from '../shared/bookingRules';
import { daysBetweenInclusive, rankResourcesForRequest } from '../shared/matching';
import type { ResourceMatchResult } from '../shared/matching';
import type {
  Booking,
  BookingConditionChecklist,
  BookingEvent,
  BookingStatus,
  CommunityRequest,
  Conversation,
  ConversationMessage,
  ItemCondition,
  ListingStatus,
  ModerationLogEntry,
  NotificationItem,
  PlatformSettings,
  ReliabilityMetrics,
  ReportCategory,
  RequestStatus,
  ResourceCategory,
  ResourceListing,
  RestrictionLevel,
  Review,
  SafetyReport,
  TrustSummary,
  UrgencyLevel,
  UserProfile,
} from '../shared/types';

/**
 * Supabase Database & Storage Service Layer (Client / RLS-enforced).
 * Uses ONLY the public browser client (`getSupabaseClient()`) so PostgreSQL Row Level Security
 * enforces every access check. Returns `{ ok: false }` gracefully when env vars are unset.
 */

export interface SupabaseServiceResult<T> {
  ok: boolean;
  data: T | null;
  error: string | null;
}

export interface EarlyAccessSignupSummary {
  id: string;
  email: string;
  cityArea: string;
  interest: 'borrow' | 'lend' | 'both' | 'institution';
  consentedAt: string;
  createdAt: string;
}

function requireClient(): { client: SupabaseClient } | { error: string } {
  const client = getSupabaseClient();
  if (!client) {
    return {
      error: 'Supabase is not configured. SHARESPACE is currently running in local SQLite Demo Mode.',
    };
  }
  return { client };
}

export interface PublicProfileSummary {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  cityArea: string;
  avatarUrl: string | null;
  preferredCategories: ResourceCategory[];
  emailVerified: boolean;
  phoneVerified: boolean;
  identityVerified: boolean;
  restrictionLevel: RestrictionLevel;
  showActivityPublicly: boolean;
  isDemo: boolean;
  createdAt: string;
}

async function fetchPublicProfilesMap(
  client: SupabaseClient,
  ids: string[]
): Promise<Map<string, PublicProfileSummary>> {
  const unique = [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))];
  const map = new Map<string, PublicProfileSummary>();
  if (unique.length === 0) return map;

  const { data } = await client.from('public_profiles').select('*').in('id', unique);
  for (const row of data || []) {
    const id = String(row.id);
    map.set(id, {
      id,
      username: String(row.username),
      displayName: String(row.display_name),
      bio: String(row.bio ?? ''),
      cityArea: String(row.city_area ?? ''),
      avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
      preferredCategories: Array.isArray(row.preferred_categories)
        ? (row.preferred_categories as ResourceCategory[])
        : [],
      emailVerified: Boolean(row.email_verified),
      phoneVerified: Boolean(row.phone_verified),
      identityVerified: Boolean(row.identity_verified),
      restrictionLevel: String(row.restriction_level ?? 'none') as RestrictionLevel,
      showActivityPublicly: Boolean(row.show_activity_publicly),
      isDemo: Boolean(row.is_demo),
      createdAt: String(row.created_at),
    });
  }
  return map;
}

function mapResourceRow(
  row: Record<string, any>,
  profilesMap?: Map<string, PublicProfileSummary>
): ResourceListing {
  const imagesRaw = Array.isArray(row.resource_images)
    ? [...row.resource_images].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
    : [];
  const images = imagesRaw.map((i) => String(i.image_url)).filter(Boolean);
  const avail = Array.isArray(row.resource_availability)
    ? row.resource_availability[0]
    : row.resource_availability;
  const ownerId = String(row.owner_id);
  const owner = profilesMap?.get(ownerId) || null;

  return {
    id: String(row.id),
    ownerId,
    ownerName: owner?.displayName,
    ownerUsername: owner?.username,
    ownerAvatarUrl: owner?.avatarUrl ?? null,
    ownerEmailVerified: owner?.emailVerified,
    ownerPhoneVerified: owner?.phoneVerified,
    ownerIdentityVerified: owner?.identityVerified,
    ownerIsDemo: owner?.isDemo,
    title: String(row.title),
    description: String(row.description),
    category: String(row.category) as ResourceCategory,
    images: images.length > 0 ? images : ['svg:other'],
    generalLocation: String(row.general_location),
    isFree: Boolean(row.is_free),
    pricePerDay: Number(row.price_per_day ?? 0),
    depositAmount: Number(row.deposit_amount ?? 0),
    minDurationDays: Number(row.min_duration_days ?? 1),
    maxDurationDays: Number(row.max_duration_days ?? 14),
    condition: String(row.condition) as ItemCondition,
    rules: String(row.rules ?? ''),
    handoverDetails: String(row.handover_details ?? ''),
    availableFrom: String(avail?.available_from ?? ''),
    availableTo: String(avail?.available_to ?? ''),
    blockedDates: Array.isArray(avail?.blocked_dates) ? avail.blocked_dates.map(String) : [],
    status: String(row.status) as ListingStatus,
    viewCount: Number(row.view_count ?? 0),
    isFeatured: Boolean(row.is_featured),
    isDemo: Boolean(row.is_demo),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapPlatformSettingsRow(row: Record<string, any> | null | undefined): PlatformSettings {
  if (!row) {
    return {
      commissionPercent: 5,
      featuredListingFee: 4,
      businessPlanMonthly: 29,
      institutionalAnnual: 490,
      paymentsEnabled: false,
      maintenanceNotice: '',
    };
  }
  return {
    commissionPercent: Number(row.commission_percent ?? 5),
    featuredListingFee: Number(row.featured_listing_fee ?? 4),
    businessPlanMonthly: Number(row.business_plan_monthly ?? 29),
    institutionalAnnual: Number(row.institutional_annual ?? 490),
    paymentsEnabled: Boolean(row.payments_enabled ?? false),
    maintenanceNotice: String(row.maintenance_notice ?? ''),
  };
}

function decodeImageDataUrl(dataUrl: string): {
  bytes: Uint8Array;
  contentType: string;
  extension: string;
} | null {
  const match = /^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const contentType = match[1].toLowerCase();
  const extRaw = match[2].toLowerCase();
  const extension = extRaw === 'jpeg' ? 'jpg' : extRaw;
  const binary = atob(match[3]);
  if (binary.length === 0 || binary.length > 2 * 1024 * 1024) return null;
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, contentType, extension };
}

export const storageService = {
  async uploadImageDataUrl(params: {
    userId: string;
    dataUrl: string;
    bucket?: 'resource-images' | 'safety-evidence';
  }): Promise<SupabaseServiceResult<{ url: string }>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const decoded = decodeImageDataUrl(params.dataUrl);
    if (!decoded) {
      return {
        ok: false,
        data: null,
        error: 'Invalid image. Only JPEG, PNG, or WebP files up to 2MB are allowed.',
      };
    }

    const bucket = params.bucket ?? 'resource-images';
    const filePath = `${params.userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${decoded.extension}`;

    const { error } = await ctx.client.storage.from(bucket).upload(filePath, decoded.bytes, {
      contentType: decoded.contentType,
      upsert: false,
    });
    if (error) {
      return { ok: false, data: null, error: error.message };
    }

    if (bucket === 'resource-images') {
      const { data } = ctx.client.storage.from(bucket).getPublicUrl(filePath);
      return { ok: true, data: { url: data.publicUrl }, error: null };
    }

    const { data: signed, error: signErr } = await ctx.client.storage
      .from(bucket)
      .createSignedUrl(filePath, 60 * 60 * 24 * 7);
    if (signErr || !signed) {
      return { ok: false, data: null, error: signErr?.message || 'Unable to sign uploaded file URL.' };
    }
    return { ok: true, data: { url: signed.signedUrl }, error: null };
  },
};

// ---------- SETTINGS SERVICE ----------

// ---------- EARLY ACCESS SERVICE ----------

export const earlyAccessService = {
  async listForAdmin(): Promise<SupabaseServiceResult<EarlyAccessSignupSummary[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('early_access_signups')
      .select('id,email,city_area,interest,consented_at,created_at')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) return { ok: false, data: null, error: error.message };
    return {
      ok: true,
      data: (data || []).map((row) => ({
        id: String(row.id),
        email: String(row.email),
        cityArea: String(row.city_area),
        interest: String(row.interest) as EarlyAccessSignupSummary['interest'],
        consentedAt: String(row.consented_at),
        createdAt: String(row.created_at),
      })),
      error: null,
    };
  },

  async join(params: {
    email: string;
    cityArea: string;
    interest: 'borrow' | 'lend' | 'both' | 'institution';
  }): Promise<{ ok: boolean; alreadyOnList: boolean; error: string | null }> {
    const ctx = requireClient();
    if ('error' in ctx) {
      return { ok: false, alreadyOnList: false, error: ctx.error };
    }

    const { error } = await ctx.client.from('early_access_signups').insert({
      email: params.email.trim().toLowerCase(),
      city_area: params.cityArea.trim(),
      interest: params.interest,
      consent_given: true,
    });

    if (error?.code === '23505') {
      return { ok: true, alreadyOnList: true, error: null };
    }
    if (error) {
      return { ok: false, alreadyOnList: false, error: error.message };
    }
    return { ok: true, alreadyOnList: false, error: null };
  },
};

export const settingsService = {
  async getPlatformSettings(): Promise<SupabaseServiceResult<PlatformSettings>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('platform_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error) return { ok: false, data: null, error: error.message };
    return { ok: true, data: mapPlatformSettingsRow(data), error: null };
  },
};

// ---------- RESOURCES SERVICE ----------

async function fetchPaidFeaturedResourceIds(): Promise<Set<string>> {
  try {
    const response = await fetch('/api/payments/featured-listings', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return new Set();
    const payload = (await response.json()) as { resourceIds?: unknown[] };
    return new Set((payload.resourceIds || []).map((id) => String(id)));
  } catch {
    return new Set();
  }
}

function applyPaidFeaturedFlag(resource: ResourceListing, paidIds: Set<string>): ResourceListing {
  return paidIds.has(resource.id) && !resource.isFeatured
    ? { ...resource, isFeatured: true }
    : resource;
}

export const resourcesService = {
  async listActive(blockedOwnerIds: string[] = []): Promise<SupabaseServiceResult<ResourceListing[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('resources')
      .select(
        `*,
         resource_images(image_url, sort_order),
         resource_availability(available_from, available_to, blocked_dates)`
      )
      .eq('status', 'active')
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) return { ok: false, data: null, error: error.message };

    const blockedSet = new Set(blockedOwnerIds);
    const rows = (data || []).filter((r) => !blockedSet.has(String(r.owner_id)));
    const [profilesMap, paidFeaturedIds] = await Promise.all([
      fetchPublicProfilesMap(ctx.client, rows.map((r) => String(r.owner_id))),
      fetchPaidFeaturedResourceIds(),
    ]);
    return {
      ok: true,
      data: rows
        .map((row) => applyPaidFeaturedFlag(mapResourceRow(row, profilesMap), paidFeaturedIds))
        .sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured)),
      error: null,
    };
  },

  async listByOwner(ownerId: string): Promise<SupabaseServiceResult<ResourceListing[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('resources')
      .select(
        `*,
         resource_images(image_url, sort_order),
         resource_availability(available_from, available_to, blocked_dates)`
      )
      .eq('owner_id', ownerId)
      .neq('status', 'removed')
      .order('created_at', { ascending: false });

    if (error) return { ok: false, data: null, error: error.message };
    const [profilesMap, paidFeaturedIds] = await Promise.all([
      fetchPublicProfilesMap(ctx.client, [ownerId]),
      fetchPaidFeaturedResourceIds(),
    ]);
    return {
      ok: true,
      data: (data || []).map((row) => applyPaidFeaturedFlag(mapResourceRow(row, profilesMap), paidFeaturedIds)),
      error: null,
    };
  },

  async getById(resourceId: string): Promise<SupabaseServiceResult<ResourceListing>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('resources')
      .select(
        `*,
         resource_images(image_url, sort_order),
         resource_availability(available_from, available_to, blocked_dates)`
      )
      .eq('id', resourceId)
      .single();

    if (error || !data) return { ok: false, data: null, error: error?.message || 'Resource not found' };
    const [profilesMap, paidFeaturedIds] = await Promise.all([
      fetchPublicProfilesMap(ctx.client, [String(data.owner_id)]),
      fetchPaidFeaturedResourceIds(),
    ]);
    return {
      ok: true,
      data: applyPaidFeaturedFlag(mapResourceRow(data, profilesMap), paidFeaturedIds),
      error: null,
    };
  },

  async getDetail(resourceId: string): Promise<
    SupabaseServiceResult<{
      resource: ResourceListing;
      reviews: Review[];
      bookedRanges: { start_date: string; end_date: string; status: string }[];
    }>
  > {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const resItem = await this.getById(resourceId);
    if (!resItem.ok || !resItem.data) {
      return { ok: false, data: null, error: resItem.error || 'Resource not found' };
    }

    const [reviewsRes, rangesRes, statsRes] = await Promise.all([
      reviewsService.listForResource(resourceId),
      ctx.client.rpc('get_resource_booked_ranges', { p_resource_id: resourceId }),
      ctx.client.rpc('get_member_trust_stats', { p_user_id: resItem.data.ownerId }),
    ]);

    const statsRow = Array.isArray(statsRes.data) ? statsRes.data[0] : statsRes.data;
    const ownerReliability = statsRow
      ? calculateReliabilityMetrics({
          completedBookings: Number(statsRow.completed_bookings ?? 0),
          verifiedReviewsCount: Number(statsRow.verified_reviews_count ?? 0),
          averageRating:
            statsRow.average_rating !== null && statsRow.average_rating !== undefined
              ? Number(statsRow.average_rating)
              : null,
          cancellationsCount: Number(statsRow.cancellations_count ?? 0),
          resolvedReportsAgainst: Number(statsRow.resolved_reports_against ?? 0),
        })
      : undefined;

    return {
      ok: true,
      data: {
        resource: {
          ...resItem.data,
          ownerReliability,
        },
        reviews: reviewsRes.ok && reviewsRes.data ? reviewsRes.data : [],
        bookedRanges: Array.isArray(rangesRes.data)
          ? rangesRes.data.map((r: Record<string, any>) => ({
              start_date: String(r.start_date),
              end_date: String(r.end_date),
              status: String(r.status),
            }))
          : [],
      },
      error: null,
    };
  },

  async create(params: {
    ownerId: string;
    title: string;
    description: string;
    category: ResourceCategory;
    generalLocation: string;
    isFree: boolean;
    pricePerDay: number;
    depositAmount: number;
    minDurationDays: number;
    maxDurationDays: number;
    condition: ItemCondition;
    rules: string;
    handoverDetails: string;
    availableFrom: string;
    availableTo: string;
    blockedDates: string[];
    images: string[];
  }): Promise<SupabaseServiceResult<ResourceListing>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const safety = validateListingSafety(params.title, params.description, params.rules);
    if (!safety.safe) {
      return {
        ok: false,
        data: null,
        error: `Prohibited or unsafe item detected ("${safety.flaggedTerm}").`,
      };
    }

    if (params.availableTo < params.availableFrom) {
      return { ok: false, data: null, error: '"Available To" date must be on or after "Available From".' };
    }
    if (params.maxDurationDays < params.minDurationDays || params.minDurationDays < 1) {
      return { ok: false, data: null, error: 'Max duration must be >= minimum duration (at least 1 day).' };
    }
    if ((!params.isFree && params.pricePerDay < 0) || params.depositAmount < 0) {
      return { ok: false, data: null, error: 'Price and reference deposit cannot be negative.' };
    }

    const safeImages = (params.images.length > 0 ? params.images : ['svg:other']).filter(isSafeMediaUrl);
    if (safeImages.length === 0) {
      return { ok: false, data: null, error: 'One or more image URLs are invalid.' };
    }
    const cleanBlockedDates = params.blockedDates.map((d) => d.trim()).filter(isValidIsoDateString);

    const { data: inserted, error: insertErr } = await ctx.client
      .from('resources')
      .insert({
        owner_id: params.ownerId,
        title: params.title.trim(),
        description: params.description.trim(),
        category: params.category,
        general_location: params.generalLocation.trim(),
        is_free: params.isFree,
        price_per_day: params.isFree ? 0 : params.pricePerDay,
        deposit_amount: params.depositAmount,
        min_duration_days: params.minDurationDays,
        max_duration_days: params.maxDurationDays,
        condition: params.condition,
        rules: params.rules.trim(),
        handover_details: params.handoverDetails.trim(),
        status: 'active',
        is_demo: false,
      })
      .select('id')
      .single();

    if (insertErr || !inserted) {
      return { ok: false, data: null, error: insertErr?.message || 'Unable to create listing.' };
    }

    const resourceId = String(inserted.id);
    const { error: imgErr } = await ctx.client.from('resource_images').insert(
      safeImages.map((url, idx) => ({
        resource_id: resourceId,
        image_url: url,
        sort_order: idx,
      }))
    );
    if (imgErr) {
      await ctx.client.from('resources').delete().eq('id', resourceId);
      return { ok: false, data: null, error: imgErr.message || 'Unable to save listing images.' };
    }

    const { error: availErr } = await ctx.client.from('resource_availability').insert({
      resource_id: resourceId,
      available_from: params.availableFrom,
      available_to: params.availableTo,
      blocked_dates: cleanBlockedDates,
    });
    if (availErr) {
      await ctx.client.from('resources').delete().eq('id', resourceId);
      return { ok: false, data: null, error: availErr.message || 'Unable to save availability window.' };
    }

    return this.getById(resourceId);
  },

  async update(
    resourceId: string,
    params: {
      title?: string;
      description?: string;
      category?: ResourceCategory;
      generalLocation?: string;
      isFree?: boolean;
      pricePerDay?: number;
      depositAmount?: number;
      minDurationDays?: number;
      maxDurationDays?: number;
      condition?: ItemCondition;
      rules?: string;
      handoverDetails?: string;
      availableFrom?: string;
      availableTo?: string;
      blockedDates?: string[];
      images?: string[];
      status?: ListingStatus;
    }
  ): Promise<SupabaseServiceResult<ResourceListing>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    if (params.title || params.description || params.rules) {
      const safety = validateListingSafety(
        params.title || '',
        params.description || '',
        params.rules || ''
      );
      if (!safety.safe) {
        return {
          ok: false,
          data: null,
          error: `Prohibited or unsafe item detected ("${safety.flaggedTerm}").`,
        };
      }
    }

    if (
      params.availableFrom !== undefined &&
      params.availableTo !== undefined &&
      params.availableTo < params.availableFrom
    ) {
      return { ok: false, data: null, error: '"Available To" date must be on or after "Available From".' };
    }
    if (
      params.minDurationDays !== undefined &&
      params.maxDurationDays !== undefined &&
      params.maxDurationDays < params.minDurationDays
    ) {
      return { ok: false, data: null, error: 'Max duration must be >= minimum duration.' };
    }
    if (
      (params.pricePerDay !== undefined && params.pricePerDay < 0) ||
      (params.depositAmount !== undefined && params.depositAmount < 0)
    ) {
      return { ok: false, data: null, error: 'Price and reference deposit cannot be negative.' };
    }
    if (params.images && params.images.some((url) => !isSafeMediaUrl(url))) {
      return { ok: false, data: null, error: 'One or more image URLs are invalid.' };
    }

    const patch: Record<string, unknown> = {};
    if (params.title !== undefined) patch.title = params.title.trim();
    if (params.description !== undefined) patch.description = params.description.trim();
    if (params.category !== undefined) patch.category = params.category;
    if (params.generalLocation !== undefined) patch.general_location = params.generalLocation.trim();
    if (params.isFree !== undefined) patch.is_free = params.isFree;
    if (params.pricePerDay !== undefined) {
      patch.price_per_day = params.isFree ? 0 : params.pricePerDay;
    }
    if (params.depositAmount !== undefined) patch.deposit_amount = params.depositAmount;
    if (params.minDurationDays !== undefined) patch.min_duration_days = params.minDurationDays;
    if (params.maxDurationDays !== undefined) patch.max_duration_days = params.maxDurationDays;
    if (params.condition !== undefined) patch.condition = params.condition;
    if (params.rules !== undefined) patch.rules = params.rules.trim();
    if (params.handoverDetails !== undefined) patch.handover_details = params.handoverDetails.trim();
    if (params.status !== undefined) patch.status = params.status;

    if (Object.keys(patch).length > 0) {
      const { error } = await ctx.client.from('resources').update(patch).eq('id', resourceId);
      if (error) return { ok: false, data: null, error: error.message };
    }

    if (params.availableFrom !== undefined && params.availableTo !== undefined) {
      const cleanBlockedDates = (params.blockedDates ?? [])
        .map((d) => d.trim())
        .filter(isValidIsoDateString);
      const { error: availErr } = await ctx.client.from('resource_availability').upsert(
        {
          resource_id: resourceId,
          available_from: params.availableFrom,
          available_to: params.availableTo,
          blocked_dates: cleanBlockedDates,
        },
        { onConflict: 'resource_id' }
      );
      if (availErr) return { ok: false, data: null, error: availErr.message };
    }

    if (params.images && params.images.length > 0) {
      const { error: delErr } = await ctx.client
        .from('resource_images')
        .delete()
        .eq('resource_id', resourceId);
      if (delErr) return { ok: false, data: null, error: delErr.message };
      const { error: imgErr } = await ctx.client.from('resource_images').insert(
        params.images.map((url, idx) => ({
          resource_id: resourceId,
          image_url: url,
          sort_order: idx,
        }))
      );
      if (imgErr) return { ok: false, data: null, error: imgErr.message };
    }

    return this.getById(resourceId);
  },

  async updateStatus(
    resourceId: string,
    status: ListingStatus
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client.from('resources').update({ status }).eq('id', resourceId);
    return { ok: !error, data: null, error: error?.message || null };
  },

  async remove(resourceId: string): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client.from('resources').delete().eq('id', resourceId);
    return { ok: !error, data: null, error: error?.message || null };
  },
};

// ---------- BOOKINGS SERVICE ----------

export const bookingsService = {
  async listForUser(userId: string): Promise<SupabaseServiceResult<Booking[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('bookings')
      .select(
        `*,
         resource:resources(title, general_location, resource_images(image_url, sort_order)),
         events:booking_events(*),
         review:reviews(id, rating, comment, owner_response, created_at)`
      )
      .or(`borrower_id.eq.${userId},owner_id.eq.${userId}`)
      .order('created_at', { ascending: false });

    if (error) return { ok: false, data: null, error: error.message };

    const profileIds: string[] = [];
    for (const row of data || []) {
      profileIds.push(String(row.borrower_id), String(row.owner_id));
      if (Array.isArray(row.events)) {
        for (const ev of row.events) profileIds.push(String(ev.actor_id));
      }
    }
    const profilesMap = await fetchPublicProfilesMap(ctx.client, profileIds);

    const mapped: Booking[] = (data || []).map((row: Record<string, any>) => {
      const imgs = Array.isArray(row.resource?.resource_images)
        ? [...row.resource.resource_images].sort(
            (a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)
          )
        : [];
      const events: BookingEvent[] = Array.isArray(row.events)
        ? [...row.events]
            .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
            .map((ev: Record<string, any>) => ({
              id: String(ev.id),
              bookingId: String(ev.booking_id),
              actorId: String(ev.actor_id),
              actorName: profilesMap.get(String(ev.actor_id))?.displayName || 'Member',
              eventType: String(ev.event_type),
              note: String(ev.note ?? ''),
              createdAt: String(ev.created_at),
            }))
        : [];
      const reviewRaw = Array.isArray(row.review) ? row.review[0] : row.review;

      return {
        id: String(row.id),
        resourceId: String(row.resource_id),
        resourceTitle: row.resource?.title ? String(row.resource.title) : undefined,
        resourceImage: imgs[0]?.image_url ? String(imgs[0].image_url) : undefined,
        resourceLocation: row.resource?.general_location
          ? String(row.resource.general_location)
          : undefined,
        borrowerId: String(row.borrower_id),
        borrowerName: profilesMap.get(String(row.borrower_id))?.displayName,
        ownerId: String(row.owner_id),
        ownerName: profilesMap.get(String(row.owner_id))?.displayName,
        startDate: String(row.start_date),
        endDate: String(row.end_date),
        totalDays: Number(row.total_days),
        estimatedTotal: Number(row.estimated_total ?? 0),
        depositAmount: Number(row.deposit_amount ?? 0),
        status: String(row.status) as BookingStatus,
        purposeNote: String(row.purpose_note ?? ''),
        handoverBorrowerConfirmed: Boolean(row.handover_borrower_confirmed),
        handoverOwnerConfirmed: Boolean(row.handover_owner_confirmed),
        returnBorrowerConfirmed: Boolean(row.return_borrower_confirmed),
        returnOwnerConfirmed: Boolean(row.return_owner_confirmed),
        conditionChecklist: normalizeConditionChecklist(row.condition_checklist ?? {}),
        handoverPhotos: Array.isArray(row.handover_photos) ? row.handover_photos.map(String) : [],
        returnPhotos: Array.isArray(row.return_photos) ? row.return_photos.map(String) : [],
        isDemo: Boolean(row.is_demo),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        events,
        existingReview: reviewRaw
          ? {
              id: String(reviewRaw.id),
              rating: Number(reviewRaw.rating),
              comment: String(reviewRaw.comment),
              ownerResponse: reviewRaw.owner_response ? String(reviewRaw.owner_response) : null,
              createdAt: String(reviewRaw.created_at),
            }
          : null,
      };
    });

    return { ok: true, data: mapped, error: null };
  },

  async create(params: {
    resourceId: string;
    borrowerId: string;
    ownerId?: string;
    startDate: string;
    endDate: string;
    pricePerDay?: number;
    isFree?: boolean;
    depositAmount?: number;
    purposeNote: string;
  }): Promise<SupabaseServiceResult<{ id: string }>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    if (!isValidIsoDateString(params.startDate) || !isValidIsoDateString(params.endDate)) {
      return { ok: false, data: null, error: 'Please provide valid start and end dates.' };
    }
    if (params.endDate < params.startDate) {
      return { ok: false, data: null, error: 'End date must be on or after start date.' };
    }

    const { data: resRow, error: resErr } = await ctx.client
      .from('resources')
      .select(
        `owner_id, is_free, price_per_day, deposit_amount, min_duration_days, max_duration_days, status,
         resource_availability(available_from, available_to, blocked_dates)`
      )
      .eq('id', params.resourceId)
      .single();

    if (resErr || !resRow) {
      return { ok: false, data: null, error: 'Resource listing not found.' };
    }
    if (resRow.status !== 'active') {
      return { ok: false, data: null, error: 'This listing is not currently accepting bookings.' };
    }

    const ownerId = String(resRow.owner_id);
    const isFree = Boolean(resRow.is_free);
    const pricePerDay = Number(resRow.price_per_day ?? 0);
    const depositAmount = Number(resRow.deposit_amount ?? 0);
    const minDurationDays = Number(resRow.min_duration_days ?? 1);
    const maxDurationDays = Number(resRow.max_duration_days ?? 14);

    if (ownerId === params.borrowerId) {
      return { ok: false, data: null, error: 'You cannot book your own listing.' };
    }

    const totalDays = daysBetweenInclusive(params.startDate, params.endDate);
    if (totalDays < minDurationDays || totalDays > maxDurationDays) {
      return {
        ok: false,
        data: null,
        error: `Booking duration must be between ${minDurationDays} and ${maxDurationDays} days.`,
      };
    }

    const availRaw = Array.isArray(resRow.resource_availability)
      ? resRow.resource_availability[0]
      : resRow.resource_availability;
    if (availRaw) {
      const blocked = Array.isArray(availRaw.blocked_dates)
        ? availRaw.blocked_dates.map(String)
        : [];
      if (
        !isWithinAvailabilityWindow(
          params.startDate,
          params.endDate,
          String(availRaw.available_from),
          String(availRaw.available_to),
          blocked
        )
      ) {
        return {
          ok: false,
          data: null,
          error: 'Selected dates are outside the availability window or include owner-blocked dates.',
        };
      }
    }

    const rangesRes = await ctx.client.rpc('get_resource_booked_ranges', {
      p_resource_id: params.resourceId,
    });
    const existingRanges = Array.isArray(rangesRes.data)
      ? rangesRes.data.map((r: Record<string, any>, idx: number) => ({
          id: `range-${idx}`,
          startDate: String(r.start_date),
          endDate: String(r.end_date),
          status: String(r.status) as BookingStatus,
        }))
      : [];
    if (hasBookingConflict(params.startDate, params.endDate, existingRanges)) {
      return {
        ok: false,
        data: null,
        error: 'Selected dates conflict with an already confirmed or active booking.',
      };
    }

    const estimatedTotal = isFree ? 0 : pricePerDay * totalDays;

    const { data, error } = await ctx.client
      .from('bookings')
      .insert({
        resource_id: params.resourceId,
        borrower_id: params.borrowerId,
        owner_id: ownerId,
        start_date: params.startDate,
        end_date: params.endDate,
        total_days: totalDays,
        estimated_total: estimatedTotal,
        deposit_amount: depositAmount || 0,
        status: 'Pending',
        purpose_note: params.purposeNote.trim(),
        handover_borrower_confirmed: false,
        handover_owner_confirmed: false,
        return_borrower_confirmed: false,
        return_owner_confirmed: false,
        is_demo: false,
      })
      .select('id')
      .single();

    if (error || !data) {
      return { ok: false, data: null, error: error?.message || 'Unable to create booking.' };
    }

    await ctx.client.from('booking_events').insert({
      booking_id: data.id,
      actor_id: params.borrowerId,
      event_type: 'Booking Requested',
      note: params.purposeNote.trim() || 'Booking request submitted',
    });

    return { ok: true, data: { id: String(data.id) }, error: null };
  },

  async performAction(params: {
    bookingId: string;
    actorId: string;
    actorRole: 'member' | 'admin';
    action: 'accept' | 'decline' | 'cancel' | 'confirm_handover' | 'confirm_return' | 'dispute' | 'resolve_dispute';
    note?: string;
    reason?: string;
    evidenceUrls?: string[];
  }): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data: row, error: fetchErr } = await ctx.client
      .from('bookings')
      .select('*')
      .eq('id', params.bookingId)
      .single();

    if (fetchErr || !row) {
      return { ok: false, data: null, error: fetchErr?.message || 'Booking not found.' };
    }

    const currentStatus = String(row.status) as BookingStatus;
    const ownerId = String(row.owner_id);
    const borrowerId = String(row.borrower_id);
    const permission = canPerformBookingAction(
      { status: currentStatus, ownerId, borrowerId },
      params.actorId,
      params.actorRole,
      params.action
    );
    if (!permission.allowed) {
      return { ok: false, data: null, error: permission.reason || 'Action not allowed.' };
    }

    const isOwner = ownerId === params.actorId;
    const isBorrower = borrowerId === params.actorId;
    const updatePayload: Record<string, unknown> = {};
    let eventType = 'Status Updated';
    let eventNote = params.note?.trim() || '';

    switch (params.action) {
      case 'accept': {
        const rangesRes = await ctx.client.rpc('get_resource_booked_ranges', {
          p_resource_id: row.resource_id,
        });
        const existingRanges = Array.isArray(rangesRes.data)
          ? rangesRes.data.map((r: Record<string, any>, idx: number) => ({
              id: `range-${idx}`,
              startDate: String(r.start_date),
              endDate: String(r.end_date),
              status: String(r.status) as BookingStatus,
            }))
          : [];
        if (hasBookingConflict(String(row.start_date), String(row.end_date), existingRanges)) {
          return {
            ok: false,
            data: null,
            error: 'Booking dates conflict with an already confirmed booking.',
          };
        }
        updatePayload.status = 'Handover Pending';
        eventType = 'Booking Accepted';
        if (!eventNote) eventNote = 'Owner accepted booking; awaiting two-party handover confirmation';
        break;
      }

      case 'decline':
        updatePayload.status = 'Declined';
        eventType = 'Booking Declined';
        if (!eventNote) eventNote = 'Declined by resource owner';
        break;

      case 'cancel':
        updatePayload.status = 'Cancelled';
        eventType = 'Booking Cancelled';
        if (!eventNote) eventNote = isBorrower ? 'Cancelled by borrower' : 'Cancelled by owner';
        break;

      case 'confirm_handover': {
        const borrowerDone = isBorrower ? true : Boolean(row.handover_borrower_confirmed);
        const ownerDone = isOwner ? true : Boolean(row.handover_owner_confirmed);
        if (isBorrower) updatePayload.handover_borrower_confirmed = true;
        if (isOwner) updatePayload.handover_owner_confirmed = true;
        updatePayload.status = borrowerDone && ownerDone ? 'Active' : 'Handover Pending';
        eventType =
          borrowerDone && ownerDone
            ? 'Handover Confirmed (Both Parties)'
            : isOwner
              ? 'Owner Confirmed Handover'
              : 'Borrower Confirmed Handover';
        break;
      }

      case 'confirm_return': {
        const borrowerDone = isBorrower ? true : Boolean(row.return_borrower_confirmed);
        const ownerDone = isOwner ? true : Boolean(row.return_owner_confirmed);
        if (isBorrower) updatePayload.return_borrower_confirmed = true;
        if (isOwner) updatePayload.return_owner_confirmed = true;
        updatePayload.status = borrowerDone && ownerDone ? 'Completed' : 'Return Pending';
        eventType =
          borrowerDone && ownerDone
            ? 'Return Confirmed (Completed)'
            : isOwner
              ? 'Owner Confirmed Return'
              : 'Borrower Confirmed Return';
        break;
      }

      case 'dispute':
        updatePayload.status = 'Disputed';
        eventType = 'Dispute Opened';
        if (!eventNote) eventNote = params.reason?.trim() || 'Booking dispute filed';
        break;

      case 'resolve_dispute':
        updatePayload.status = 'Completed';
        eventType = 'Dispute Resolved by Moderation';
        if (!eventNote) eventNote = 'Resolved by platform moderation';
        break;
    }

    const { error: updErr } = await ctx.client
      .from('bookings')
      .update(updatePayload)
      .eq('id', params.bookingId);
    if (updErr) {
      return { ok: false, data: null, error: updErr.message };
    }

    await ctx.client.from('booking_events').insert({
      booking_id: params.bookingId,
      actor_id: params.actorId,
      event_type: eventType,
      note: eventNote,
    });

    if (params.action === 'dispute') {
      const safeEvidence = (params.evidenceUrls || []).filter(isSafeMediaUrl).slice(0, 4);
      await ctx.client.from('reports').insert({
        reporter_id: params.actorId,
        target_type: 'dispute',
        target_id: params.bookingId,
        category: 'booking_dispute',
        reason: params.reason?.trim() || 'Booking dispute',
        details: eventNote,
        evidence_urls: safeEvidence,
      });
    }

    return { ok: true, data: null, error: null };
  },

  async updateSafetyChecklist(params: {
    bookingId: string;
    actorId: string;
    conditionChecklist: BookingConditionChecklist;
    handoverPhotos?: string[];
    returnPhotos?: string[];
  }): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const payload: Record<string, unknown> = {
      condition_checklist: normalizeConditionChecklist(params.conditionChecklist),
    };
    if (params.handoverPhotos) payload.handover_photos = params.handoverPhotos.slice(0, 6);
    if (params.returnPhotos) payload.return_photos = params.returnPhotos.slice(0, 6);

    const { error } = await ctx.client.from('bookings').update(payload).eq('id', params.bookingId);
    if (error) return { ok: false, data: null, error: error.message };

    await ctx.client.from('booking_events').insert({
      booking_id: params.bookingId,
      actor_id: params.actorId,
      event_type: 'Condition Record Updated',
      note: 'Updated item condition checklist / inspection photos',
    });

    return { ok: true, data: null, error: null };
  },
};

// ---------- REQUESTS SERVICE ----------

export const requestsService = {
  async listAll(blockedRequesterIds: string[] = []): Promise<SupabaseServiceResult<CommunityRequest[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('requests')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) return { ok: false, data: null, error: error.message };

    const blockedSet = new Set(blockedRequesterIds);
    const visibleRows = (data || []).filter(
      (r: Record<string, any>) => !blockedSet.has(String(r.requester_id))
    );

    const profilesMap = await fetchPublicProfilesMap(
      ctx.client,
      visibleRows.map((r) => String(r.requester_id))
    );

    const mapped: CommunityRequest[] = visibleRows.map((r: Record<string, any>) => {
      const reqId = String(r.requester_id);
      const prof = profilesMap.get(reqId);
      return {
        id: String(r.id),
        requesterId: reqId,
        requesterName: prof?.displayName,
        requesterUsername: prof?.username,
        title: String(r.title),
        category: String(r.category) as ResourceCategory,
        description: String(r.description),
        generalLocation: String(r.general_location),
        neededFrom: String(r.needed_from),
        neededTo: String(r.needed_to),
        maxBudgetPerDay: Number(r.max_budget_per_day ?? 0),
        wantsFreeOnly: Boolean(r.wants_free_only),
        preferredCondition: String(r.preferred_condition) as ItemCondition,
        urgency: String(r.urgency) as UrgencyLevel,
        additionalDetails: String(r.additional_details ?? ''),
        status: String(r.status) as RequestStatus,
        isDemo: Boolean(r.is_demo),
        createdAt: String(r.created_at),
      };
    });

    return { ok: true, data: mapped, error: null };
  },

  async getMatches(
    requestId: string
  ): Promise<SupabaseServiceResult<{ request: CommunityRequest; matches: ResourceMatchResult[] }>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data: reqRow, error } = await ctx.client
      .from('requests')
      .select('*')
      .eq('id', requestId)
      .single();
    if (error || !reqRow) {
      return { ok: false, data: null, error: error?.message || 'Request not found' };
    }

    const profilesMap = await fetchPublicProfilesMap(ctx.client, [String(reqRow.requester_id)]);
    const prof = profilesMap.get(String(reqRow.requester_id));
    const request: CommunityRequest = {
      id: String(reqRow.id),
      requesterId: String(reqRow.requester_id),
      requesterName: prof?.displayName,
      requesterUsername: prof?.username,
      title: String(reqRow.title),
      category: String(reqRow.category) as ResourceCategory,
      description: String(reqRow.description),
      generalLocation: String(reqRow.general_location),
      neededFrom: String(reqRow.needed_from),
      neededTo: String(reqRow.needed_to),
      maxBudgetPerDay: Number(reqRow.max_budget_per_day ?? 0),
      wantsFreeOnly: Boolean(reqRow.wants_free_only),
      preferredCondition: String(reqRow.preferred_condition) as ItemCondition,
      urgency: String(reqRow.urgency) as UrgencyLevel,
      additionalDetails: String(reqRow.additional_details ?? ''),
      status: String(reqRow.status) as RequestStatus,
      isDemo: Boolean(reqRow.is_demo),
      createdAt: String(reqRow.created_at),
    };

    const activeRes = await resourcesService.listActive();
    const matches = rankResourcesForRequest(
      request,
      activeRes.ok && activeRes.data ? activeRes.data : []
    );

    return { ok: true, data: { request, matches }, error: null };
  },

  async create(params: {
    requesterId: string;
    title: string;
    category: ResourceCategory;
    description: string;
    generalLocation: string;
    neededFrom: string;
    neededTo: string;
    maxBudgetPerDay: number;
    wantsFreeOnly: boolean;
    preferredCondition: ItemCondition;
    urgency: UrgencyLevel;
    additionalDetails: string;
  }): Promise<SupabaseServiceResult<CommunityRequest>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    if (!isValidIsoDateString(params.neededFrom) || !isValidIsoDateString(params.neededTo)) {
      return { ok: false, data: null, error: 'Please provide valid needed dates.' };
    }
    if (params.neededTo < params.neededFrom) {
      return { ok: false, data: null, error: '"Needed To" date must be on or after "Needed From".' };
    }

    const safety = validateListingSafety(params.title, params.description, params.additionalDetails);
    if (!safety.safe) {
      return { ok: false, data: null, error: 'Request contains prohibited or unsafe items.' };
    }

    const { data, error } = await ctx.client
      .from('requests')
      .insert({
        requester_id: params.requesterId,
        title: params.title.trim(),
        category: params.category,
        description: params.description.trim(),
        general_location: params.generalLocation.trim(),
        needed_from: params.neededFrom,
        needed_to: params.neededTo,
        max_budget_per_day: params.wantsFreeOnly ? 0 : params.maxBudgetPerDay,
        wants_free_only: params.wantsFreeOnly,
        preferred_condition: params.preferredCondition,
        urgency: params.urgency,
        additional_details: params.additionalDetails.trim(),
        status: 'Open',
        is_demo: false,
      })
      .select('*')
      .single();

    if (error || !data) {
      return { ok: false, data: null, error: error?.message || 'Unable to create request.' };
    }

    return {
      ok: true,
      data: {
        id: String(data.id),
        requesterId: String(data.requester_id),
        title: String(data.title),
        category: String(data.category) as ResourceCategory,
        description: String(data.description),
        generalLocation: String(data.general_location),
        neededFrom: String(data.needed_from),
        neededTo: String(data.needed_to),
        maxBudgetPerDay: Number(data.max_budget_per_day ?? 0),
        wantsFreeOnly: Boolean(data.wants_free_only),
        preferredCondition: String(data.preferred_condition) as ItemCondition,
        urgency: String(data.urgency) as UrgencyLevel,
        additionalDetails: String(data.additional_details ?? ''),
        status: String(data.status) as RequestStatus,
        isDemo: Boolean(data.is_demo),
        createdAt: String(data.created_at),
      },
      error: null,
    };
  },

  async updateStatus(
    requestId: string,
    status: RequestStatus
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client.from('requests').update({ status }).eq('id', requestId);
    return { ok: !error, data: null, error: error?.message || null };
  },
};

// ---------- FAVORITES SERVICE ----------

export const favoritesService = {
  async listIds(userId: string): Promise<SupabaseServiceResult<string[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('favorites')
      .select('resource_id')
      .eq('user_id', userId);

    if (error) return { ok: false, data: null, error: error.message };
    return { ok: true, data: (data || []).map((r) => String(r.resource_id)), error: null };
  },

  async toggle(userId: string, resourceId: string): Promise<SupabaseServiceResult<{ saved: boolean }>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data: existing, error: checkErr } = await ctx.client
      .from('favorites')
      .select('resource_id')
      .eq('user_id', userId)
      .eq('resource_id', resourceId)
      .maybeSingle();

    if (checkErr) return { ok: false, data: null, error: checkErr.message };

    if (existing) {
      const { error } = await ctx.client
        .from('favorites')
        .delete()
        .eq('user_id', userId)
        .eq('resource_id', resourceId);
      return { ok: !error, data: error ? null : { saved: false }, error: error?.message || null };
    }

    const { error } = await ctx.client
      .from('favorites')
      .insert({ user_id: userId, resource_id: resourceId });
    return { ok: !error, data: error ? null : { saved: true }, error: error?.message || null };
  },
};

// ---------- REVIEWS SERVICE ----------

export const reviewsService = {
  async listForResource(resourceId: string): Promise<SupabaseServiceResult<Review[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('reviews')
      .select('*')
      .eq('resource_id', resourceId)
      .order('created_at', { ascending: false });

    if (error) return { ok: false, data: null, error: error.message };

    const profilesMap = await fetchPublicProfilesMap(
      ctx.client,
      (data || []).map((r) => String(r.reviewer_id))
    );

    const mapped: Review[] = (data || []).map((r: Record<string, any>) => ({
      id: String(r.id),
      bookingId: String(r.booking_id),
      resourceId: String(r.resource_id),
      reviewerId: String(r.reviewer_id),
      reviewerName: profilesMap.get(String(r.reviewer_id))?.displayName || 'Verified Borrower',
      revieweeId: String(r.reviewee_id),
      rating: Number(r.rating),
      comment: String(r.comment),
      ownerResponse: r.owner_response ? String(r.owner_response) : null,
      isReported: Boolean(r.is_reported),
      createdAt: String(r.created_at),
    }));

    return { ok: true, data: mapped, error: null };
  },

  async submit(params: {
    bookingId: string;
    resourceId: string;
    reviewerId: string;
    revieweeId: string;
    rating: number;
    comment: string;
  }): Promise<SupabaseServiceResult<{ id: string }>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('reviews')
      .insert({
        booking_id: params.bookingId,
        resource_id: params.resourceId,
        reviewer_id: params.reviewerId,
        reviewee_id: params.revieweeId,
        rating: params.rating,
        comment: params.comment.trim(),
      })
      .select('id')
      .single();

    if (error || !data) {
      return { ok: false, data: null, error: error?.message || 'Unable to submit review.' };
    }
    return { ok: true, data: { id: String(data.id) }, error: null };
  },

  async respond(reviewId: string, ownerResponse: string): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('reviews')
      .update({ owner_response: ownerResponse.trim() })
      .eq('id', reviewId);
    return { ok: !error, data: null, error: error?.message || null };
  },
};

// ---------- NOTIFICATIONS SERVICE ----------

export const notificationsService = {
  async listForUser(userId: string): Promise<SupabaseServiceResult<NotificationItem[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) return { ok: false, data: null, error: error.message };

    const mapped: NotificationItem[] = (data || []).map((n: Record<string, any>) => ({
      id: String(n.id),
      userId: String(n.user_id),
      type: String(n.type) as NotificationItem['type'],
      title: String(n.title),
      body: String(n.body),
      linkView: n.link_view ? String(n.link_view) : undefined,
      linkId: n.link_id ? String(n.link_id) : undefined,
      isRead: Boolean(n.is_read),
      createdAt: String(n.created_at),
    }));

    return { ok: true, data: mapped, error: null };
  },

  async markRead(userId: string, notificationId: string): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', userId);
    return { ok: !error, data: null, error: error?.message || null };
  },

  async markAllRead(userId: string): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);
    return { ok: !error, data: null, error: error?.message || null };
  },
};

// ---------- MESSAGING SERVICE ----------

export const messagingService = {
  async listConversationsForUser(userId: string): Promise<SupabaseServiceResult<Conversation[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('conversations')
      .select(
        `*,
         resource:resources(title),
         messages(id, sender_id, body, is_read, created_at)`
      )
      .or(`participant_a.eq.${userId},participant_b.eq.${userId}`)
      .order('created_at', { ascending: false });

    if (error) return { ok: false, data: null, error: error.message };

    const otherIds = (data || []).map((c: Record<string, any>) =>
      String(c.participant_a) === userId ? String(c.participant_b) : String(c.participant_a)
    );
    const profilesMap = await fetchPublicProfilesMap(ctx.client, otherIds);

    const mapped: Conversation[] = (data || []).map((c: Record<string, any>) => {
      const pA = String(c.participant_a);
      const pB = String(c.participant_b);
      const otherId = pA === userId ? pB : pA;
      const otherProf = profilesMap.get(otherId);
      const msgs = Array.isArray(c.messages)
        ? [...c.messages].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        : [];
      const latest = msgs[msgs.length - 1];
      const unreadCount = msgs.filter(
        (m) => String(m.sender_id) !== userId && !Boolean(m.is_read)
      ).length;

      return {
        id: String(c.id),
        bookingId: c.booking_id ? String(c.booking_id) : null,
        resourceId: c.resource_id ? String(c.resource_id) : null,
        resourceTitle: c.resource?.title ? String(c.resource.title) : undefined,
        participantA: pA,
        participantB: pB,
        otherPartyId: otherId,
        otherPartyName: otherProf?.displayName || 'Community Member',
        otherPartyUsername: otherProf?.username || 'member',
        lastMessage: latest ? String(latest.body) : null,
        lastMessageAt: latest ? String(latest.created_at) : null,
        unreadCount,
      };
    });

    mapped.sort((a, b) =>
      String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || ''))
    );

    return { ok: true, data: mapped, error: null };
  },

  async createOrGetConversation(params: {
    actorId: string;
    recipientId: string;
    resourceId?: string | null;
  }): Promise<SupabaseServiceResult<{ conversationId: string }>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    if (params.actorId === params.recipientId) {
      return { ok: false, data: null, error: 'Cannot message yourself.' };
    }

    const { data: existingList } = await ctx.client
      .from('conversations')
      .select('id, participant_a, participant_b, resource_id')
      .or(
        `and(participant_a.eq.${params.actorId},participant_b.eq.${params.recipientId}),and(participant_a.eq.${params.recipientId},participant_b.eq.${params.actorId})`
      );

    const matching = (existingList || []).find((c) =>
      params.resourceId ? c.resource_id === params.resourceId : true
    );
    if (matching) {
      return { ok: true, data: { conversationId: String(matching.id) }, error: null };
    }

    const { data: created, error } = await ctx.client
      .from('conversations')
      .insert({
        participant_a: params.actorId,
        participant_b: params.recipientId,
        resource_id: params.resourceId || null,
      })
      .select('id')
      .single();

    if (error || !created) {
      return { ok: false, data: null, error: error?.message || 'Could not create conversation.' };
    }
    return { ok: true, data: { conversationId: String(created.id) }, error: null };
  },

  async listMessages(
    conversationId: string,
    currentUserId: string
  ): Promise<SupabaseServiceResult<ConversationMessage[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    // Mark incoming messages as read silently (RLS allows recipient update)
    void ctx.client
      .from('messages')
      .update({ is_read: true })
      .eq('conversation_id', conversationId)
      .neq('sender_id', currentUserId)
      .eq('is_read', false);

    const { data, error } = await ctx.client
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });

    if (error) return { ok: false, data: null, error: error.message };

    const profilesMap = await fetchPublicProfilesMap(
      ctx.client,
      (data || []).map((m) => String(m.sender_id))
    );

    const mapped: ConversationMessage[] = (data || []).map((m: Record<string, any>) => ({
      id: String(m.id),
      conversationId: String(m.conversation_id),
      senderId: String(m.sender_id),
      senderName: profilesMap.get(String(m.sender_id))?.displayName || 'Member',
      body: String(m.body),
      isRead: Boolean(m.is_read),
      createdAt: String(m.created_at),
    }));

    return { ok: true, data: mapped, error: null };
  },

  async sendMessage(params: {
    conversationId: string;
    senderId: string;
    body: string;
  }): Promise<SupabaseServiceResult<ConversationMessage[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client.from('messages').insert({
      conversation_id: params.conversationId,
      sender_id: params.senderId,
      body: params.body.trim(),
    });

    if (error) return { ok: false, data: null, error: error.message };
    return this.listMessages(params.conversationId, params.senderId);
  },
};

// ---------- SAFETY & BLOCKING SERVICE ----------

export const safetyService = {
  async fileReport(params: {
    reporterId: string;
    targetType: 'user' | 'listing' | 'review' | 'dispute';
    targetId: string;
    category: ReportCategory;
    reason: string;
    details: string;
    evidenceUrls?: string[];
  }): Promise<SupabaseServiceResult<{ id: string }>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('reports')
      .insert({
        reporter_id: params.reporterId,
        target_type: params.targetType,
        target_id: params.targetId,
        category: params.category,
        reason: params.reason.trim(),
        details: params.details.trim(),
        evidence_urls: (params.evidenceUrls || []).slice(0, 4),
      })
      .select('id')
      .single();

    if (error || !data) {
      return { ok: false, data: null, error: error?.message || 'Could not submit report.' };
    }
    return { ok: true, data: { id: String(data.id) }, error: null };
  },

  async listBlockedUsers(
    userId: string
  ): Promise<SupabaseServiceResult<{ id: string; displayName: string; username: string; createdAt: string }[]>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('user_blocks')
      .select('blocked_id, created_at')
      .eq('blocker_id', userId)
      .order('created_at', { ascending: false });

    if (error) return { ok: false, data: null, error: error.message };
    const profilesMap = await fetchPublicProfilesMap(
      ctx.client,
      (data || []).map((b) => String(b.blocked_id))
    );

    return {
      ok: true,
      data: (data || []).map((b) => {
        const id = String(b.blocked_id);
        const prof = profilesMap.get(id);
        return {
          id,
          displayName: prof?.displayName || 'Blocked Member',
          username: prof?.username || 'member',
          createdAt: String(b.created_at),
        };
      }),
      error: null,
    };
  },

  async blockUser(blockerId: string, blockedId: string): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('user_blocks')
      .upsert({ blocker_id: blockerId, blocked_id: blockedId }, { onConflict: 'blocker_id,blocked_id' });
    return { ok: !error, data: null, error: error?.message || null };
  },

  async unblockUser(blockerId: string, blockedId: string): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('user_blocks')
      .delete()
      .eq('blocker_id', blockerId)
      .eq('blocked_id', blockedId);
    return { ok: !error, data: null, error: error?.message || null };
  },
};

// ---------- PROFILES & TRUST SERVICE ----------

export const profilesService = {
  async getPublicById(profileId: string): Promise<SupabaseServiceResult<PublicProfileSummary>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { data, error } = await ctx.client
      .from('public_profiles')
      .select('*')
      .eq('id', profileId)
      .single();

    if (error || !data) {
      return { ok: false, data: null, error: error?.message || 'Profile not found' };
    }

    return {
      ok: true,
      data: {
        id: String(data.id),
        username: String(data.username),
        displayName: String(data.display_name),
        bio: String(data.bio ?? ''),
        cityArea: String(data.city_area ?? ''),
        avatarUrl: data.avatar_url ? String(data.avatar_url) : null,
        preferredCategories: Array.isArray(data.preferred_categories)
          ? (data.preferred_categories as ResourceCategory[])
          : [],
        emailVerified: Boolean(data.email_verified),
        phoneVerified: Boolean(data.phone_verified),
        identityVerified: Boolean(data.identity_verified),
        restrictionLevel: String(data.restriction_level ?? 'none') as RestrictionLevel,
        showActivityPublicly: Boolean(data.show_activity_publicly),
        isDemo: Boolean(data.is_demo),
        createdAt: String(data.created_at),
      },
      error: null,
    };
  },

  async getOwnSessionProfile(
    authUser: SupabaseAuthUser
  ): Promise<SupabaseServiceResult<{ user: UserProfile; reliability: ReliabilityMetrics }>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    let { data: row, error } = await ctx.client
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (!row && !error) {
      // Edge safety: if auth trigger was delayed, create initial unverified profile row
      const meta = (authUser.user_metadata || {}) as Record<string, unknown>;
      const usernameFallback = `member_${authUser.id.slice(0, 8)}`;
      await ctx.client.from('profiles').insert({
        id: authUser.id,
        email: authUser.email || '',
        username: String(meta.username || usernameFallback).toLowerCase(),
        display_name: String(meta.display_name || 'Community Member'),
        city_area: String(meta.city_area || 'Campus Area'),
      });
      const retry = await ctx.client.from('profiles').select('*').eq('id', authUser.id).single();
      row = retry.data;
      error = retry.error;
    }

    if (error || !row) {
      return { ok: false, data: null, error: error?.message || 'Unable to load profile.' };
    }

    const [roleRes, statsRes] = await Promise.all([
      ctx.client.from('admin_roles').select('role').eq('user_id', authUser.id).maybeSingle(),
      ctx.client.rpc('get_member_trust_stats', { p_user_id: authUser.id }),
    ]);

    const statsRow = Array.isArray(statsRes.data) ? statsRes.data[0] : statsRes.data;
    const reliability = calculateReliabilityMetrics({
      completedBookings: Number(statsRow?.completed_bookings ?? 0),
      verifiedReviewsCount: Number(statsRow?.verified_reviews_count ?? 0),
      averageRating:
        statsRow?.average_rating !== null && statsRow?.average_rating !== undefined
          ? Number(statsRow.average_rating)
          : null,
      cancellationsCount: Number(statsRow?.cancellations_count ?? 0),
      resolvedReportsAgainst: Number(statsRow?.resolved_reports_against ?? 0),
    });

    const isAdmin = roleRes.data?.role === 'admin' || roleRes.data?.role === 'moderator';
    const emailConfirmed = Boolean(authUser.email_confirmed_at || row.email_verified);

    const user: UserProfile = {
      id: String(row.id),
      email: String(row.email || authUser.email || ''),
      username: String(row.username),
      displayName: String(row.display_name),
      bio: String(row.bio ?? ''),
      cityArea: String(row.city_area ?? ''),
      avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
      preferredCategories: Array.isArray(row.preferred_categories)
        ? (row.preferred_categories as ResourceCategory[])
        : [],
      emailVerified: emailConfirmed,
      phoneVerified: Boolean(row.phone_verified),
      phoneLast4: row.phone_last4 ? String(row.phone_last4) : null,
      identityVerified: Boolean(row.identity_verified),
      restrictionLevel: String(row.restriction_level ?? 'none') as RestrictionLevel,
      role: isAdmin ? 'admin' : 'member',
      isDemo: Boolean(row.is_demo),
      showActivityPublicly: Boolean(row.show_activity_publicly ?? true),
      allowRequestAlerts: Boolean(row.allow_request_alerts ?? true),
      createdAt: String(row.created_at),
    };

    return { ok: true, data: { user, reliability }, error: null };
  },

  async getProfileBundle(profileId: string): Promise<
    SupabaseServiceResult<{
      profile: {
        id: string;
        username: string;
        displayName: string;
        bio: string;
        avatarUrl: string | null;
        cityArea: string;
        preferredCategories: ResourceCategory[];
        emailVerified: boolean;
        phoneVerified: boolean;
        phoneLast4: string | null;
        identityVerified: boolean;
        restrictionLevel: RestrictionLevel;
        isDemo: boolean;
        createdAt: string;
      };
      trustSummary: TrustSummary;
      listings: ResourceListing[];
      reviews: Review[];
    }>
  > {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const [pubRes, statsRes, listingsRes, revRes] = await Promise.all([
      this.getPublicById(profileId),
      ctx.client.rpc('get_member_trust_stats', { p_user_id: profileId }),
      resourcesService.listByOwner(profileId),
      ctx.client
        .from('reviews')
        .select('*, resource:resources(title)')
        .eq('reviewee_id', profileId)
        .order('created_at', { ascending: false }),
    ]);

    if (!pubRes.ok || !pubRes.data) {
      return { ok: false, data: null, error: pubRes.error || 'Profile not found.' };
    }

    const prof = pubRes.data;
    const statsRow = Array.isArray(statsRes.data) ? statsRes.data[0] : statsRes.data;
    const trustSummary = calculateTrustSummary({
      createdAt: prof.createdAt,
      completedBookings: Number(statsRow?.completed_bookings ?? 0),
      totalBookingsCount: Number(statsRow?.total_bookings_count ?? 0),
      verifiedReviewsCount: Number(statsRow?.verified_reviews_count ?? 0),
      averageRating:
        statsRow?.average_rating !== null && statsRow?.average_rating !== undefined
          ? Number(statsRow.average_rating)
          : null,
      cancellationsCount: Number(statsRow?.cancellations_count ?? 0),
      resolvedReportsAgainst: Number(statsRow?.resolved_reports_against ?? 0),
      onTimeConfirmationsCount: Number(statsRow?.on_time_confirmations_count ?? 0),
      emailVerified: prof.emailVerified,
      phoneVerified: prof.phoneVerified,
      identityVerified: prof.identityVerified,
      isDemoProfile: prof.isDemo,
    });

    const reviewerMap = await fetchPublicProfilesMap(
      ctx.client,
      (revRes.data || []).map((r) => String(r.reviewer_id))
    );

    const reviews: Review[] = (revRes.data || []).map((r: Record<string, any>) => ({
      id: String(r.id),
      bookingId: String(r.booking_id),
      resourceId: String(r.resource_id),
      resourceTitle: r.resource?.title ? String(r.resource.title) : undefined,
      reviewerId: String(r.reviewer_id),
      reviewerName: reviewerMap.get(String(r.reviewer_id))?.displayName || 'Community Member',
      revieweeId: String(r.reviewee_id),
      rating: Number(r.rating),
      comment: String(r.comment),
      ownerResponse: r.owner_response ? String(r.owner_response) : null,
      isReported: Boolean(r.is_reported),
      createdAt: String(r.created_at),
    }));

    return {
      ok: true,
      data: {
        profile: {
          ...prof,
          phoneLast4: null,
        },
        trustSummary,
        listings: (listingsRes.ok && listingsRes.data ? listingsRes.data : []).filter(
          (l) => l.status === 'active'
        ),
        reviews,
      },
      error: null,
    };
  },

  async updateOwnProfile(
    userId: string,
    params: {
      displayName: string;
      username: string;
      bio: string;
      cityArea: string;
      preferredCategories: ResourceCategory[];
      avatarUrl: string | null;
    }
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('profiles')
      .update({
        display_name: params.displayName.trim(),
        username: params.username.trim().toLowerCase(),
        bio: params.bio.trim(),
        city_area: params.cityArea.trim(),
        preferred_categories: params.preferredCategories,
        avatar_url: params.avatarUrl,
      })
      .eq('id', userId);

    return { ok: !error, data: null, error: error?.message || null };
  },
};

// ---------- ADMIN MODERATION SERVICE (Protected by Supabase RLS `is_admin()`) ----------

export const adminSupabaseService = {
  async getOverview(): Promise<
    SupabaseServiceResult<{
      analytics: {
        totalUsers: number;
        activeUsers: number;
        totalListings: number;
        bookingRequests: number;
        completedBookings: number;
        unfulfilledRequests: number;
        openReportsCount: number;
        popularCategories: { category: string; count: number }[];
      };
      users: (UserProfile & { isSuspended: boolean })[];
      listings: ResourceListing[];
      requests: CommunityRequest[];
      bookings: {
        id: string;
        resourceTitle: string;
        borrowerName: string;
        ownerName: string;
        startDate: string;
        endDate: string;
        status: string;
        estimatedTotal: number;
      }[];
      reports: SafetyReport[];
      reviews: {
        id: string;
        bookingId: string;
        resourceTitle: string;
        reviewerName: string;
        rating: number;
        comment: string;
        isReported: boolean;
        createdAt: string;
      }[];
      moderationLogs: ModerationLogEntry[];
      categories: { id: number; name: string; slug: string }[];
      settings: PlatformSettings;
    }>
  > {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const [
      profRes,
      rolesRes,
      resRes,
      reqRes,
      bookRes,
      repRes,
      revRes,
      logsRes,
      catRes,
      setRes,
    ] = await Promise.all([
      ctx.client.from('profiles').select('*').order('created_at', { ascending: false }),
      ctx.client.from('admin_roles').select('*'),
      ctx.client
        .from('resources')
        .select('*, resource_images(image_url, sort_order), resource_availability(available_from, available_to, blocked_dates)')
        .order('created_at', { ascending: false }),
      ctx.client.from('requests').select('*').order('created_at', { ascending: false }),
      ctx.client.from('bookings').select('*').order('created_at', { ascending: false }),
      ctx.client.from('reports').select('*').order('created_at', { ascending: false }),
      ctx.client.from('reviews').select('*').order('created_at', { ascending: false }),
      ctx.client.from('moderation_logs').select('*').order('created_at', { ascending: false }).limit(60),
      ctx.client.from('categories').select('id, name, slug').order('sort_order', { ascending: true }),
      ctx.client.from('platform_settings').select('*').eq('id', 1).maybeSingle(),
    ]);

    if (profRes.error) {
      return { ok: false, data: null, error: profRes.error.message };
    }

    const adminSet = new Set(
      (rolesRes.data || [])
        .filter((r) => r.role === 'admin' || r.role === 'moderator')
        .map((r) => String(r.user_id))
    );

    const profileMap = new Map<string, PublicProfileSummary>();
    const users: (UserProfile & { isSuspended: boolean })[] = (profRes.data || []).map(
      (row: Record<string, any>) => {
        const id = String(row.id);
        const mapped: UserProfile & { isSuspended: boolean } = {
          id,
          email: String(row.email),
          username: String(row.username),
          displayName: String(row.display_name),
          bio: String(row.bio ?? ''),
          cityArea: String(row.city_area ?? ''),
          avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
          preferredCategories: Array.isArray(row.preferred_categories)
            ? (row.preferred_categories as ResourceCategory[])
            : [],
          emailVerified: Boolean(row.email_verified),
          phoneVerified: Boolean(row.phone_verified),
          phoneLast4: row.phone_last4 ? String(row.phone_last4) : null,
          identityVerified: Boolean(row.identity_verified),
          restrictionLevel: String(row.restriction_level ?? 'none') as RestrictionLevel,
          role: adminSet.has(id) ? 'admin' : 'member',
          isDemo: Boolean(row.is_demo),
          showActivityPublicly: Boolean(row.show_activity_publicly ?? true),
          allowRequestAlerts: Boolean(row.allow_request_alerts ?? true),
          createdAt: String(row.created_at),
          isSuspended: Boolean(row.is_suspended),
        };
        profileMap.set(id, {
          id,
          username: mapped.username,
          displayName: mapped.displayName,
          bio: mapped.bio,
          cityArea: mapped.cityArea,
          avatarUrl: mapped.avatarUrl,
          preferredCategories: mapped.preferredCategories,
          emailVerified: mapped.emailVerified,
          phoneVerified: mapped.phoneVerified,
          identityVerified: mapped.identityVerified,
          restrictionLevel: mapped.restrictionLevel,
          showActivityPublicly: mapped.showActivityPublicly,
          isDemo: mapped.isDemo,
          createdAt: mapped.createdAt,
        });
        return mapped;
      }
    );

    const listings = (resRes.data || []).map((row) => mapResourceRow(row, profileMap));
    const listingTitleMap = new Map(listings.map((l) => [l.id, l.title]));

    const requests: CommunityRequest[] = (reqRes.data || []).map((r: Record<string, any>) => ({
      id: String(r.id),
      requesterId: String(r.requester_id),
      requesterName: profileMap.get(String(r.requester_id))?.displayName,
      requesterUsername: profileMap.get(String(r.requester_id))?.username,
      title: String(r.title),
      category: String(r.category) as ResourceCategory,
      description: String(r.description),
      generalLocation: String(r.general_location),
      neededFrom: String(r.needed_from),
      neededTo: String(r.needed_to),
      maxBudgetPerDay: Number(r.max_budget_per_day ?? 0),
      wantsFreeOnly: Boolean(r.wants_free_only),
      preferredCondition: String(r.preferred_condition) as ItemCondition,
      urgency: String(r.urgency) as UrgencyLevel,
      additionalDetails: String(r.additional_details ?? ''),
      status: String(r.status) as RequestStatus,
      isDemo: Boolean(r.is_demo),
      createdAt: String(r.created_at),
    }));

    const bookings = (bookRes.data || []).map((b: Record<string, any>) => ({
      id: String(b.id),
      resourceTitle: listingTitleMap.get(String(b.resource_id)) || 'Resource',
      borrowerName: profileMap.get(String(b.borrower_id))?.displayName || 'Borrower',
      ownerName: profileMap.get(String(b.owner_id))?.displayName || 'Owner',
      startDate: String(b.start_date),
      endDate: String(b.end_date),
      status: String(b.status),
      estimatedTotal: Number(b.estimated_total ?? 0),
    }));

    const reports: SafetyReport[] = (repRes.data || []).map((rep: Record<string, any>) => ({
      id: String(rep.id),
      reporterId: String(rep.reporter_id),
      reporterName: profileMap.get(String(rep.reporter_id))?.displayName || 'Member',
      targetType: String(rep.target_type) as SafetyReport['targetType'],
      targetId: String(rep.target_id),
      category: String(rep.category || 'suspicious_listing') as ReportCategory,
      reason: String(rep.reason),
      details: String(rep.details ?? ''),
      evidenceUrls: Array.isArray(rep.evidence_urls) ? rep.evidence_urls.map(String) : [],
      status: String(rep.status) as SafetyReport['status'],
      adminNotes: rep.admin_notes ? String(rep.admin_notes) : null,
      createdAt: String(rep.created_at),
    }));

    const reviews = (revRes.data || []).map((rev: Record<string, any>) => ({
      id: String(rev.id),
      bookingId: String(rev.booking_id),
      resourceTitle: listingTitleMap.get(String(rev.resource_id)) || 'Listing',
      reviewerName: profileMap.get(String(rev.reviewer_id))?.displayName || 'Member',
      rating: Number(rev.rating),
      comment: String(rev.comment),
      isReported: Boolean(rev.is_reported),
      createdAt: String(rev.created_at),
    }));

    const moderationLogs: ModerationLogEntry[] = (logsRes.data || []).map((l: Record<string, any>) => ({
      id: String(l.id),
      actorId: String(l.actor_id),
      actorName: String(l.actor_name),
      actionType: String(l.action_type),
      targetType: String(l.target_type),
      targetId: String(l.target_id),
      summary: String(l.summary),
      createdAt: String(l.created_at),
    }));

    const catCounts = new Map<string, number>();
    for (const l of listings) {
      if (l.status === 'active') {
        catCounts.set(l.category, (catCounts.get(l.category) || 0) + 1);
      }
    }
    const popularCategories = [...catCounts.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    return {
      ok: true,
      data: {
        analytics: {
          totalUsers: users.length,
          activeUsers: users.filter((u) => !u.isSuspended).length,
          totalListings: listings.filter((l) => l.status !== 'removed').length,
          bookingRequests: bookings.length,
          completedBookings: bookings.filter((b) => b.status === 'Completed').length,
          unfulfilledRequests: requests.filter((r) => r.status === 'Open' || r.status === 'Matching').length,
          openReportsCount: reports.filter((r) => r.status === 'open' || r.status === 'under_review').length,
          popularCategories,
        },
        users,
        listings,
        requests,
        bookings,
        reports,
        reviews,
        moderationLogs,
        categories: (catRes.data || []).map((c: Record<string, any>) => ({
          id: Number(c.id),
          name: String(c.name),
          slug: String(c.slug),
        })),
        settings: mapPlatformSettingsRow(setRes.data),
      },
      error: null,
    };
  },

  async setUserSuspension(
    actorId: string,
    actorName: string,
    targetUserId: string,
    suspend: boolean
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };
    if (targetUserId === actorId) {
      return { ok: false, data: null, error: 'Cannot suspend or restore your own admin account.' };
    }

    const { error } = await ctx.client
      .from('profiles')
      .update({
        is_suspended: suspend,
        restriction_level: suspend ? 'suspended' : 'none',
      })
      .eq('id', targetUserId);
    if (error) return { ok: false, data: null, error: error.message };

    await ctx.client.from('moderation_logs').insert({
      actor_id: actorId,
      actor_name: actorName,
      action_type: suspend ? 'user_suspended' : 'user_restored',
      target_type: 'user',
      target_id: targetUserId,
      summary: `${suspend ? 'Suspended' : 'Restored'} member account ${targetUserId}`,
    });
    return { ok: true, data: null, error: null };
  },

  async setUserRestriction(
    actorId: string,
    actorName: string,
    targetUserId: string,
    restrictionLevel: RestrictionLevel,
    note: string
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };
    if (targetUserId === actorId) {
      return { ok: false, data: null, error: 'Cannot modify restriction level on your own admin account.' };
    }

    const { error } = await ctx.client
      .from('profiles')
      .update({
        restriction_level: restrictionLevel,
        is_suspended: restrictionLevel === 'suspended',
      })
      .eq('id', targetUserId);
    if (error) return { ok: false, data: null, error: error.message };

    await ctx.client.from('moderation_logs').insert({
      actor_id: actorId,
      actor_name: actorName,
      action_type: 'user_restriction',
      target_type: 'user',
      target_id: targetUserId,
      summary: note || `Set restriction level to ${restrictionLevel}`,
    });
    return { ok: true, data: null, error: null };
  },

  async moderateListing(
    actorId: string,
    actorName: string,
    listingId: string,
    status: 'active' | 'paused' | 'removed'
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client.from('resources').update({ status }).eq('id', listingId);
    if (error) return { ok: false, data: null, error: error.message };

    await ctx.client.from('moderation_logs').insert({
      actor_id: actorId,
      actor_name: actorName,
      action_type: 'listing_moderated',
      target_type: 'listing',
      target_id: listingId,
      summary: `Set listing ${listingId} status to ${status}`,
    });
    return { ok: true, data: null, error: null };
  },

  async updateReport(
    actorId: string,
    actorName: string,
    reportId: string,
    status: SafetyReport['status'],
    adminNotes: string
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('reports')
      .update({ status, admin_notes: adminNotes })
      .eq('id', reportId);
    if (error) return { ok: false, data: null, error: error.message };

    await ctx.client.from('moderation_logs').insert({
      actor_id: actorId,
      actor_name: actorName,
      action_type: 'report_updated',
      target_type: 'report',
      target_id: reportId,
      summary: `Marked report ${reportId} as ${status}`,
    });
    return { ok: true, data: null, error: null };
  },

  async clearReviewFlag(
    actorId: string,
    actorName: string,
    reviewId: string
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('reviews')
      .update({ is_reported: false })
      .eq('id', reviewId);
    if (error) return { ok: false, data: null, error: error.message };

    await ctx.client.from('moderation_logs').insert({
      actor_id: actorId,
      actor_name: actorName,
      action_type: 'review_flag_cleared',
      target_type: 'review',
      target_id: reviewId,
      summary: `Cleared flag on review ${reviewId}`,
    });
    return { ok: true, data: null, error: null };
  },

  async deleteReview(
    actorId: string,
    actorName: string,
    reviewId: string
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client.from('reviews').delete().eq('id', reviewId);
    if (error) return { ok: false, data: null, error: error.message };

    await ctx.client.from('moderation_logs').insert({
      actor_id: actorId,
      actor_name: actorName,
      action_type: 'review_deleted',
      target_type: 'review',
      target_id: reviewId,
      summary: `Deleted review ${reviewId}`,
    });
    return { ok: true, data: null, error: null };
  },

  async updatePlatformSettings(
    actorId: string,
    actorName: string,
    settings: PlatformSettings
  ): Promise<SupabaseServiceResult<null>> {
    const ctx = requireClient();
    if ('error' in ctx) return { ok: false, data: null, error: ctx.error };

    const { error } = await ctx.client
      .from('platform_settings')
      .update({
        commission_percent: settings.commissionPercent,
        featured_listing_fee: settings.featuredListingFee,
        business_plan_monthly: settings.businessPlanMonthly,
        institutional_annual: settings.institutionalAnnual,
        maintenance_notice: settings.maintenanceNotice,
      })
      .eq('id', 1);
    if (error) return { ok: false, data: null, error: error.message };

    await ctx.client.from('moderation_logs').insert({
      actor_id: actorId,
      actor_name: actorName,
      action_type: 'settings_updated',
      target_type: 'platform_settings',
      target_id: '1',
      summary: 'Updated platform configuration',
    });
    return { ok: true, data: null, error: null };
  },
};
