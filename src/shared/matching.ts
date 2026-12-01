import type { CommunityRequest, ItemCondition, ResourceCategory, ResourceListing } from './types';

export interface MatchFactor {
  label: string;
  points: number;
  maxPoints: number;
  reason: string;
}

export interface ResourceMatchResult {
  resource: ResourceListing;
  score: number; // 0 to 100
  reasons: string[];
  factors: MatchFactor[];
  estimatedTotalCost: number;
  daysRequested: number;
}

const CONDITION_RANK: Record<ItemCondition, number> = {
  Fair: 1,
  Good: 2,
  'Like New': 3,
  New: 4,
};

export function daysBetweenInclusive(startIso: string, endIso: string): number {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diff);
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function datesOverlapWindow(
  neededFrom: string,
  neededTo: string,
  availFrom: string,
  availTo: string,
  blockedDates: string[] = []
): boolean {
  if (!neededFrom || !neededTo || !availFrom || !availTo) return true;
  const nFrom = new Date(neededFrom).getTime();
  const nTo = new Date(neededTo).getTime();
  const aFrom = new Date(availFrom).getTime();
  const aTo = new Date(availTo).getTime();
  if ([nFrom, nTo, aFrom, aTo].some(Number.isNaN)) return true;
  if (nFrom < aFrom || nTo > aTo) return false;
  for (const blocked of blockedDates) {
    const bTime = new Date(blocked).getTime();
    if (!Number.isNaN(bTime) && bTime >= nFrom && bTime <= nTo) {
      return false;
    }
  }
  return true;
}

/**
 * Deterministic, modular rule-based matching scorer.
 * Clearly explainable factor weights (no fake AI claims); replaceable with an external LLM scorer if desired.
 */
export function computeMatchScore(
  request: Pick<
    CommunityRequest,
    | 'title'
    | 'category'
    | 'description'
    | 'generalLocation'
    | 'neededFrom'
    | 'neededTo'
    | 'maxBudgetPerDay'
    | 'wantsFreeOnly'
    | 'preferredCondition'
  >,
  resource: ResourceListing,
  userPreferredCategories: ResourceCategory[] = []
): ResourceMatchResult {
  const factors: MatchFactor[] = [];
  const daysRequested = daysBetweenInclusive(request.neededFrom, request.neededTo);
  const estimatedTotalCost = resource.isFree ? 0 : resource.pricePerDay * daysRequested;

  // 1. Category Match (28 pts)
  const categoryPoints = resource.category === request.category ? 28 : 0;
  factors.push({
    label: 'Category',
    points: categoryPoints,
    maxPoints: 28,
    reason:
      categoryPoints > 0
        ? `Exact ${resource.category} category match`
        : `Different category (${resource.category})`,
  });

  // 2. Keyword Match (22 pts)
  const reqTokens = new Set([
    ...tokenize(request.title),
    ...tokenize(request.description),
  ]);
  const resText = `${resource.title} ${resource.description}`.toLowerCase();
  let matchedKeywords = 0;
  const matchedWords: string[] = [];
  for (const token of reqTokens) {
    if (resText.includes(token)) {
      matchedKeywords += 1;
      matchedWords.push(token);
    }
  }
  const keywordPoints =
    reqTokens.size === 0
      ? 10
      : Math.min(22, Math.round((matchedKeywords / Math.min(reqTokens.size, 4)) * 22));
  factors.push({
    label: 'Keywords',
    points: keywordPoints,
    maxPoints: 22,
    reason:
      matchedWords.length > 0
        ? `Matches keywords: ${matchedWords.slice(0, 3).join(', ')}`
        : 'Partial semantic overlap',
  });

  // 3. Location Compatibility (15 pts)
  const reqLoc = request.generalLocation.trim().toLowerCase();
  const resLoc = resource.generalLocation.trim().toLowerCase();
  let locPoints = 4;
  let locReason = `Located in ${resource.generalLocation}`;
  if (reqLoc && resLoc) {
    if (resLoc === reqLoc) {
      locPoints = 15;
      locReason = `Same area (${resource.generalLocation})`;
    } else if (
      resLoc.includes(reqLoc) ||
      reqLoc.includes(resLoc) ||
      tokenize(reqLoc).some((t) => resLoc.includes(t))
    ) {
      locPoints = 11;
      locReason = `Nearby area (${resource.generalLocation})`;
    }
  }
  factors.push({
    label: 'Location',
    points: locPoints,
    maxPoints: 15,
    reason: locReason,
  });

  // 4. Availability Compatibility (15 pts)
  const isAvailable =
    resource.status === 'active' &&
    datesOverlapWindow(
      request.neededFrom,
      request.neededTo,
      resource.availableFrom,
      resource.availableTo,
      resource.blockedDates
    ) &&
    daysRequested >= resource.minDurationDays &&
    daysRequested <= resource.maxDurationDays;
  const availPoints = isAvailable ? 15 : 0;
  factors.push({
    label: 'Availability',
    points: availPoints,
    maxPoints: 15,
    reason: isAvailable
      ? `Available for your ${daysRequested}-day window`
      : 'Dates or duration outside listing window',
  });

  // 5. Budget Compatibility (10 pts)
  let budgetPoints = 0;
  let budgetReason = 'Above target budget';
  if (resource.isFree) {
    budgetPoints = 10;
    budgetReason = 'Free community sharing';
  } else if (!request.wantsFreeOnly && resource.pricePerDay <= request.maxBudgetPerDay) {
    budgetPoints = 10;
    budgetReason = `$${resource.pricePerDay}/day fits $${request.maxBudgetPerDay}/day budget`;
  } else if (!request.wantsFreeOnly && resource.pricePerDay <= request.maxBudgetPerDay * 1.25) {
    budgetPoints = 5;
    budgetReason = `$${resource.pricePerDay}/day is slightly above target`;
  }
  factors.push({
    label: 'Budget',
    points: budgetPoints,
    maxPoints: 10,
    reason: budgetReason,
  });

  // 6. Condition & Preference & Activity (10 pts)
  const condOk =
    CONDITION_RANK[resource.condition] >= CONDITION_RANK[request.preferredCondition];
  const prefBoost = userPreferredCategories.includes(resource.category) ? 2 : 0;
  const activityBoost = resource.viewCount > 10 ? 3 : 2;
  const qualityPoints = Math.min(10, (condOk ? 5 : 2) + prefBoost + activityBoost);
  factors.push({
    label: 'Condition & Activity',
    points: qualityPoints,
    maxPoints: 10,
    reason: `${resource.condition} condition · active listing`,
  });

  const score = Math.min(
    100,
    factors.reduce((sum, f) => sum + f.points, 0)
  );

  const reasons = factors
    .filter((f) => f.points >= f.maxPoints * 0.5)
    .map((f) => f.reason);

  return {
    resource,
    score,
    reasons: reasons.length > 0 ? reasons : ['General community catalog match'],
    factors,
    estimatedTotalCost,
    daysRequested,
  };
}

export function rankResourcesForRequest(
  request: CommunityRequest,
  resources: ResourceListing[],
  userPreferredCategories: ResourceCategory[] = []
): ResourceMatchResult[] {
  return resources
    .filter((r) => r.status === 'active' && r.ownerId !== request.requesterId)
    .map((r) => computeMatchScore(request, r, userPreferredCategories))
    .filter((m) => m.score >= 30)
    .sort((a, b) => b.score - a.score);
}

export interface DemandRadarCategoryStat {
  category: ResourceCategory;
  totalRequests: number;
  unfulfilledCount: number;
  supplyCount: number;
  demandGapRatio: number;
}

export interface DemandRadarTermStat {
  term: string;
  count: number;
  category: ResourceCategory;
  topArea: string;
}

export interface DemandRadarSummary {
  totalOpenRequests: number;
  unfulfilledRequests: number;
  categoryTrends: DemandRadarCategoryStat[];
  topRequestedItems: DemandRadarTermStat[];
  areaTrends: { area: string; requestCount: number }[];
}

/**
 * Privacy-preserving aggregated statistics for Demand Radar.
 * Never exposes requester identities, emails, or personal details.
 */
export function computeDemandRadar(
  requests: CommunityRequest[],
  resources: ResourceListing[]
): DemandRadarSummary {
  const activeRequests = requests.filter((r) => r.status !== 'Cancelled');
  const openRequests = activeRequests.filter(
    (r) => r.status === 'Open' || r.status === 'Matching'
  );

  const categoryMap = new Map<
    ResourceCategory,
    { total: number; unfulfilled: number; supply: number }
  >();

  for (const req of activeRequests) {
    const entry = categoryMap.get(req.category) || {
      total: 0,
      unfulfilled: 0,
      supply: 0,
    };
    entry.total += 1;
    if (req.status === 'Open' || req.status === 'Matching') {
      entry.unfulfilled += 1;
    }
    categoryMap.set(req.category, entry);
  }

  for (const res of resources) {
    if (res.status !== 'active') continue;
    const entry = categoryMap.get(res.category) || {
      total: 0,
      unfulfilled: 0,
      supply: 0,
    };
    entry.supply += 1;
    categoryMap.set(res.category, entry);
  }

  const categoryTrends: DemandRadarCategoryStat[] = Array.from(categoryMap.entries())
    .map(([category, stats]) => ({
      category,
      totalRequests: stats.total,
      unfulfilledCount: stats.unfulfilled,
      supplyCount: stats.supply,
      demandGapRatio: Number(
        (stats.unfulfilled / Math.max(1, stats.supply)).toFixed(2)
      ),
    }))
    .sort((a, b) => b.unfulfilledCount - a.unfulfilledCount || b.totalRequests - a.totalRequests);

  const termBuckets = new Map<
    string,
    { term: string; count: number; category: ResourceCategory; areas: Map<string, number> }
  >();

  for (const req of activeRequests) {
    const key = req.title.trim().toLowerCase();
    const existing = termBuckets.get(key) || {
      term: req.title.trim(),
      count: 0,
      category: req.category,
      areas: new Map<string, number>(),
    };
    existing.count += 1;
    existing.areas.set(
      req.generalLocation,
      (existing.areas.get(req.generalLocation) || 0) + 1
    );
    termBuckets.set(key, existing);
  }

  const topRequestedItems: DemandRadarTermStat[] = Array.from(termBuckets.values())
    .map((item) => {
      let topArea = 'Community-wide';
      let topCount = 0;
      for (const [area, c] of item.areas.entries()) {
        if (c > topCount) {
          topCount = c;
          topArea = area;
        }
      }
      return {
        term: item.term,
        count: item.count,
        category: item.category,
        topArea,
      };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const areaCounts = new Map<string, number>();
  for (const req of activeRequests) {
    areaCounts.set(
      req.generalLocation,
      (areaCounts.get(req.generalLocation) || 0) + 1
    );
  }
  const areaTrends = Array.from(areaCounts.entries())
    .map(([area, requestCount]) => ({ area, requestCount }))
    .sort((a, b) => b.requestCount - a.requestCount);

  return {
    totalOpenRequests: openRequests.length,
    unfulfilledRequests: activeRequests.filter((r) => r.status === 'Open').length,
    categoryTrends,
    topRequestedItems,
    areaTrends,
  };
}
