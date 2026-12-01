import type { Booking, CommunityRequest, ResourceListing } from '../shared/types';

/**
 * Non-sensitive Demo UI & catalog persistence helper.
 * Security boundary: Never stores passwords, auth session tokens, or private user PII in localStorage.
 */

const STORAGE_KEY = 'sharespace_demo_cache_v1';

export interface DemoLocalCache {
  theme?: 'dark' | 'light';
  lastView?: string;
  lastViewParam?: string | null;
  demoUserEmail?: string | null;
  recentSearches?: string[];
  recentlyViewedIds?: string[];
  resourcesSnapshot?: ResourceListing[];
  favoriteIdsSnapshot?: string[];
  requestsSnapshot?: CommunityRequest[];
  bookingsSnapshot?: Booking[];
  updatedAt?: string;
}

export function readDemoStorage(): DemoLocalCache {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as DemoLocalCache;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeDemoStorage(patch: Partial<DemoLocalCache>): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readDemoStorage();
    const safeEmail =
      patch.demoUserEmail !== undefined
        ? patch.demoUserEmail && patch.demoUserEmail.endsWith('.demo')
          ? patch.demoUserEmail
          : null
        : current.demoUserEmail;

    const next: DemoLocalCache = {
      ...current,
      ...patch,
      demoUserEmail: safeEmail,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota/storage restrictions in private browsing
  }
}

export function clearDemoUserStorage(): void {
  writeDemoStorage({
    demoUserEmail: null,
    favoriteIdsSnapshot: [],
    bookingsSnapshot: [],
  });
}
