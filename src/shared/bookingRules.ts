import type {
  Booking,
  BookingConditionChecklist,
  BookingStatus,
  ReliabilityMetrics,
  ReportCategory,
  TrustSummary,
} from './types';

const PROHIBITED_KEYWORDS = [
  'weapon',
  'firearm',
  'gun',
  'ammunition',
  'explosive',
  'fireworks',
  'narcotic',
  'cocaine',
  'heroin',
  'methamphetamine',
  'prescription medication',
  'prescription drug',
  'stolen',
  'counterfeit',
  'hazardous chemical',
  'pepper spray',
  'taser',
  'knuckles',
];

export function validateListingSafety(title: string, description: string, rules: string): {
  safe: boolean;
  flaggedTerm?: string;
} {
  const combined = `${title} ${description} ${rules}`.toLowerCase();
  for (const term of PROHIBITED_KEYWORDS) {
    const pattern = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (pattern.test(combined)) {
      return { safe: false, flaggedTerm: term };
    }
  }
  return { safe: true };
}

export function isDateRangeValid(startDate: string, endDate: string): boolean {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  return start.getTime() <= end.getTime();
}

export function isWithinAvailabilityWindow(
  startDate: string,
  endDate: string,
  availableFrom: string,
  availableTo: string,
  blockedDates: string[] = []
): boolean {
  if (!isDateRangeValid(startDate, endDate)) return false;
  const s = new Date(startDate).getTime();
  const e = new Date(endDate).getTime();
  const aFrom = new Date(availableFrom).getTime();
  const aTo = new Date(availableTo).getTime();
  if (Number.isNaN(aFrom) || Number.isNaN(aTo)) return false;
  if (s < aFrom || e > aTo) return false;

  for (const d of blockedDates) {
    const t = new Date(d).getTime();
    if (!Number.isNaN(t) && t >= s && t <= e) {
      return false;
    }
  }
  return true;
}

const BLOCKING_BOOKING_STATUSES: ReadonlySet<BookingStatus> = new Set([
  'Accepted',
  'Handover Pending',
  'Active',
  'Return Pending',
]);

export function hasBookingConflict(
  candidateStart: string,
  candidateEnd: string,
  existingBookings: Pick<Booking, 'id' | 'startDate' | 'endDate' | 'status'>[],
  excludeBookingId?: string
): boolean {
  const s = new Date(candidateStart).getTime();
  const e = new Date(candidateEnd).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return true;

  for (const b of existingBookings) {
    if (excludeBookingId && b.id === excludeBookingId) continue;
    if (!BLOCKING_BOOKING_STATUSES.has(b.status)) continue;
    const bs = new Date(b.startDate).getTime();
    const be = new Date(b.endDate).getTime();
    if (s <= be && e >= bs) {
      return true;
    }
  }
  return false;
}

export type BookingAction =
  | 'accept'
  | 'decline'
  | 'cancel'
  | 'confirm_handover'
  | 'confirm_return'
  | 'dispute'
  | 'resolve_dispute';

export function canPerformBookingAction(
  booking: Pick<Booking, 'status' | 'ownerId' | 'borrowerId'>,
  actorId: string,
  actorRole: 'member' | 'admin',
  action: BookingAction
): { allowed: boolean; reason?: string } {
  const isOwner = booking.ownerId === actorId;
  const isBorrower = booking.borrowerId === actorId;
  const isAdmin = actorRole === 'admin';

  if (!isOwner && !isBorrower && !isAdmin) {
    return { allowed: false, reason: 'You are not a participant in this booking.' };
  }

  switch (action) {
    case 'accept':
      if (!isOwner) return { allowed: false, reason: 'Only the resource owner can accept a booking.' };
      if (isBorrower) return { allowed: false, reason: 'Users cannot approve their own booking.' };
      if (booking.status !== 'Pending') return { allowed: false, reason: 'Only pending bookings can be accepted.' };
      return { allowed: true };

    case 'decline':
      if (!isOwner) return { allowed: false, reason: 'Only the resource owner can decline a booking.' };
      if (booking.status !== 'Pending') return { allowed: false, reason: 'Only pending bookings can be declined.' };
      return { allowed: true };

    case 'cancel':
      if (!isBorrower && !isOwner) return { allowed: false, reason: 'Unauthorized.' };
      if (!['Pending', 'Accepted', 'Handover Pending'].includes(booking.status)) {
        return { allowed: false, reason: 'Active or completed bookings cannot be cancelled.' };
      }
      return { allowed: true };

    case 'confirm_handover':
      if (!isOwner && !isBorrower) return { allowed: false, reason: 'Only booking participants can confirm handover.' };
      if (!['Accepted', 'Handover Pending'].includes(booking.status)) {
        return { allowed: false, reason: 'Booking is not awaiting handover.' };
      }
      return { allowed: true };

    case 'confirm_return':
      if (!isOwner && !isBorrower) return { allowed: false, reason: 'Only booking participants can confirm return.' };
      if (!['Active', 'Return Pending'].includes(booking.status)) {
        return { allowed: false, reason: 'Booking is not active for return.' };
      }
      return { allowed: true };

    case 'dispute':
      if (!isOwner && !isBorrower) return { allowed: false, reason: 'Only booking participants can open a dispute.' };
      if (!['Handover Pending', 'Active', 'Return Pending'].includes(booking.status)) {
        return { allowed: false, reason: 'Disputes can only be opened on active or in-handover bookings.' };
      }
      return { allowed: true };

    case 'resolve_dispute':
      if (!isAdmin) return { allowed: false, reason: 'Only administrators can resolve disputes.' };
      if (booking.status !== 'Disputed') return { allowed: false, reason: 'Booking is not disputed.' };
      return { allowed: true };
  }
}

export const DEFAULT_CONDITION_CHECKLIST: BookingConditionChecklist = {
  itemMatchesDescription: false,
  accessoriesComplete: false,
  functionalCheckPassed: false,
  returnWindowAgreed: false,
  handoverConditionNotes: '',
  returnConditionMatch: false,
  returnConditionNotes: '',
};

export function normalizeConditionChecklist(raw: unknown): BookingConditionChecklist {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CONDITION_CHECKLIST };
  }
  const obj = raw as Record<string, unknown>;
  return {
    itemMatchesDescription: Boolean(obj.itemMatchesDescription),
    accessoriesComplete: Boolean(obj.accessoriesComplete),
    functionalCheckPassed: Boolean(obj.functionalCheckPassed),
    returnWindowAgreed: Boolean(obj.returnWindowAgreed),
    handoverConditionNotes:
      typeof obj.handoverConditionNotes === 'string'
        ? obj.handoverConditionNotes.slice(0, 500)
        : '',
    returnConditionMatch: Boolean(obj.returnConditionMatch),
    returnConditionNotes:
      typeof obj.returnConditionNotes === 'string'
        ? obj.returnConditionNotes.slice(0, 500)
        : '',
  };
}

export const REPORT_CATEGORY_OPTIONS: {
  value: ReportCategory;
  label: string;
  description: string;
}[] = [
  {
    value: 'suspicious_listing',
    label: 'Suspicious listing',
    description: 'Prohibited items, scam signals, or unusual deposit demands',
  },
  {
    value: 'misleading_info',
    label: 'Misleading information',
    description: 'Inaccurate photos, condition, pricing, or availability',
  },
  {
    value: 'harassment',
    label: 'Harassment',
    description: 'Abusive messages, threats, or unwanted contact',
  },
  {
    value: 'unsafe_behavior',
    label: 'Unsafe behavior',
    description: 'Refusal of public meetup, unsafe gear, or rule violations',
  },
  {
    value: 'booking_dispute',
    label: 'Booking dispute',
    description: 'Damage disagreement, missing accessories, or late return',
  },
  {
    value: 'fraud_concern',
    label: 'Fraud concerns',
    description: 'Impersonation, off-platform payment pressure, or theft risk',
  },
  {
    value: 'review_abuse',
    label: 'Review moderation issue',
    description: 'Abusive, off-topic, or retaliatory review content',
  },
];

export function calculateAccountAgeLabel(
  createdAtIso: string,
  nowMs = Date.now()
): { days: number; label: string; memberSince: string } {
  const created = new Date(createdAtIso);
  if (Number.isNaN(created.getTime())) {
    return { days: 0, label: 'New Member', memberSince: 'Unknown' };
  }
  const diffDays = Math.max(0, Math.floor((nowMs - created.getTime()) / (24 * 60 * 60 * 1000)));
  const memberSince = created.toISOString().slice(0, 10);

  if (diffDays < 1) return { days: 0, label: 'Joined today', memberSince };
  if (diffDays < 30) return { days: diffDays, label: `${diffDays} day${diffDays === 1 ? '' : 's'}`, memberSince };
  const months = Math.floor(diffDays / 30);
  if (months < 12) return { days: diffDays, label: `${months} month${months === 1 ? '' : 's'}`, memberSince };
  const years = Math.floor(months / 12);
  return { days: diffDays, label: `${years} year${years === 1 ? '' : 's'}`, memberSince };
}

export function calculateTrustSummary(params: {
  createdAt: string;
  completedBookings: number;
  totalBookingsCount: number;
  verifiedReviewsCount: number;
  averageRating: number | null;
  cancellationsCount: number;
  resolvedReportsAgainst: number;
  onTimeConfirmationsCount: number;
  emailVerified: boolean;
  phoneVerified: boolean;
  identityVerified: boolean;
  isDemoProfile: boolean;
  nowMs?: number;
}): TrustSummary {
  const reliability = calculateReliabilityMetrics({
    completedBookings: params.completedBookings,
    verifiedReviewsCount: params.verifiedReviewsCount,
    averageRating: params.averageRating,
    cancellationsCount: params.cancellationsCount,
    resolvedReportsAgainst: params.resolvedReportsAgainst,
  });

  const age = calculateAccountAgeLabel(params.createdAt, params.nowMs);
  const cancellationRatePercent =
    params.totalBookingsCount > 0
      ? Math.round((params.cancellationsCount / params.totalBookingsCount) * 100)
      : null;

  const hasActivity =
    params.completedBookings > 0 ||
    params.verifiedReviewsCount > 0 ||
    params.cancellationsCount > 0 ||
    params.resolvedReportsAgainst > 0;

  // Transparent DEMO SCORE: computed strictly from observed activity (null if no transactions yet)
  let demoScore: number | null = null;
  if (hasActivity) {
    const raw =
      50 +
      Math.min(20, params.completedBookings * 6) +
      (params.averageRating !== null ? Math.round((params.averageRating - 3) * 10) : 0) +
      (params.emailVerified ? 5 : 0) +
      (params.phoneVerified ? 5 : 0) -
      params.cancellationsCount * 8 -
      params.resolvedReportsAgainst * 20;
    demoScore = Math.max(0, Math.min(100, raw));
  }

  const demoScoreFormula =
    'DEMO SCORE formula (shown only when booking/review activity exists): 50 base + min(20, completed × 6) + review bonus ((avg - 3) × 10) + verified email (+5) + verified phone (+5) − cancellations × 8 − upheld reports × 20.';

  return {
    ...reliability,
    memberSince: age.memberSince,
    accountAgeLabel: age.label,
    accountAgeDays: age.days,
    totalBookingsCount: params.totalBookingsCount,
    cancellationRatePercent,
    onTimeConfirmationsCount: params.onTimeConfirmationsCount,
    emailVerified: params.emailVerified,
    phoneVerified: params.phoneVerified,
    identityVerified: params.identityVerified,
    isDemoProfile: params.isDemoProfile,
    demoScore,
    demoScoreFormula,
  };
}

export function calculateReliabilityMetrics(params: {
  completedBookings: number;
  verifiedReviewsCount: number;
  averageRating: number | null;
  cancellationsCount: number;
  resolvedReportsAgainst: number;
}): ReliabilityMetrics {
  const {
    completedBookings,
    verifiedReviewsCount,
    averageRating,
    cancellationsCount,
    resolvedReportsAgainst,
  } = params;

  let tierLabel = 'New Member';
  if (resolvedReportsAgainst > 0) {
    tierLabel = 'Under Review';
  } else if (completedBookings >= 5 && (averageRating ?? 0) >= 4.5 && cancellationsCount <= 1) {
    tierLabel = 'Established Member';
  } else if (completedBookings >= 1) {
    tierLabel = 'Active Member';
  }

  const ratingSummary =
    verifiedReviewsCount > 0 && averageRating !== null
      ? `${averageRating.toFixed(1)}/5 across ${verifiedReviewsCount} completed-booking review${verifiedReviewsCount === 1 ? '' : 's'}`
      : 'No completed-booking reviews yet';

  const explanation = `Based on ${completedBookings} completed booking${completedBookings === 1 ? '' : 's'}, ${ratingSummary}, ${cancellationsCount} cancellation${cancellationsCount === 1 ? '' : 's'}, and ${resolvedReportsAgainst} upheld report${resolvedReportsAgainst === 1 ? '' : 's'}.`;

  return {
    completedBookings,
    verifiedReviewsCount,
    averageRating,
    cancellationsCount,
    resolvedReportsAgainst,
    tierLabel,
    explanation,
  };
}

export function isValidIsoDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

export function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('svg:')) return /^svg:[a-z0-9_-]+$/i.test(trimmed);
  if (trimmed.startsWith('/uploads/')) return /^\/uploads\/[a-zA-Z0-9._-]+$/.test(trimmed);
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
