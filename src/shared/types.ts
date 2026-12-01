export const RESOURCE_CATEGORIES = [
  'Books',
  'Study Materials',
  'Calculators',
  'Electronics',
  'Cameras',
  'Photography Equipment',
  'Sports Equipment',
  'Musical Instruments',
  'Tools',
  'Event Decorations',
  'Furniture',
  'Creative Equipment',
  'Workspace',
  'Other',
] as const;

export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

export type ItemCondition = 'New' | 'Like New' | 'Good' | 'Fair';

export type ListingStatus = 'active' | 'paused' | 'archived' | 'removed';

export type BookingStatus =
  | 'Pending'
  | 'Accepted'
  | 'Declined'
  | 'Cancelled'
  | 'Handover Pending'
  | 'Active'
  | 'Return Pending'
  | 'Completed'
  | 'Disputed';

export type RequestStatus = 'Open' | 'Matching' | 'Matched' | 'Fulfilled' | 'Cancelled';

export type UrgencyLevel = 'Flexible' | 'This Week' | 'Urgent';

export type RestrictionLevel = 'none' | 'warning' | 'restricted' | 'suspended';

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  cityArea: string;
  avatarUrl: string | null;
  preferredCategories: ResourceCategory[];
  emailVerified: boolean;
  phoneVerified: boolean;
  phoneLast4: string | null;
  identityVerified: boolean;
  restrictionLevel: RestrictionLevel;
  role: 'member' | 'admin';
  isDemo: boolean;
  showActivityPublicly: boolean;
  allowRequestAlerts: boolean;
  createdAt: string;
}

export interface VerificationRecord {
  id: string;
  verificationType: 'email' | 'phone' | 'identity';
  status: 'pending' | 'verified' | 'not_integrated';
  isDemoVerification: boolean;
  verifiedAt: string | null;
}

export interface ReliabilityMetrics {
  completedBookings: number;
  verifiedReviewsCount: number;
  averageRating: number | null;
  cancellationsCount: number;
  resolvedReportsAgainst: number;
  tierLabel: string;
  explanation: string;
}

export interface TrustSummary extends ReliabilityMetrics {
  memberSince: string;
  accountAgeLabel: string;
  accountAgeDays: number;
  totalBookingsCount: number;
  cancellationRatePercent: number | null;
  onTimeConfirmationsCount: number;
  emailVerified: boolean;
  phoneVerified: boolean;
  identityVerified: boolean;
  isDemoProfile: boolean;
  demoScore: number | null;
  demoScoreFormula: string;
}

export interface ResourceListing {
  id: string;
  ownerId: string;
  ownerName?: string;
  ownerUsername?: string;
  ownerAvatarUrl?: string | null;
  ownerEmailVerified?: boolean;
  ownerPhoneVerified?: boolean;
  ownerIdentityVerified?: boolean;
  ownerIsDemo?: boolean;
  ownerReliability?: ReliabilityMetrics;
  title: string;
  description: string;
  category: ResourceCategory;
  images: string[];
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
  status: ListingStatus;
  viewCount: number;
  isFeatured: boolean;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityRequest {
  id: string;
  requesterId: string;
  requesterName?: string;
  requesterUsername?: string;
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
  status: RequestStatus;
  isDemo: boolean;
  createdAt: string;
}

export interface BookingEvent {
  id: string;
  bookingId: string;
  actorId: string;
  actorName?: string;
  eventType: string;
  note: string;
  createdAt: string;
}

export interface BookingConditionChecklist {
  itemMatchesDescription: boolean;
  accessoriesComplete: boolean;
  functionalCheckPassed: boolean;
  returnWindowAgreed: boolean;
  handoverConditionNotes: string;
  returnConditionMatch: boolean;
  returnConditionNotes: string;
}

export interface Booking {
  id: string;
  resourceId: string;
  resourceTitle?: string;
  resourceImage?: string;
  resourceLocation?: string;
  borrowerId: string;
  borrowerName?: string;
  ownerId: string;
  ownerName?: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  estimatedTotal: number;
  depositAmount: number;
  status: BookingStatus;
  purposeNote: string;
  handoverBorrowerConfirmed: boolean;
  handoverOwnerConfirmed: boolean;
  returnBorrowerConfirmed: boolean;
  returnOwnerConfirmed: boolean;
  conditionChecklist: BookingConditionChecklist;
  handoverPhotos: string[];
  returnPhotos: string[];
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  events?: BookingEvent[];
  existingReview?: {
    id: string;
    rating: number;
    comment: string;
    ownerResponse: string | null;
    createdAt: string;
  } | null;
}

export interface Review {
  id: string;
  bookingId: string;
  resourceId: string;
  resourceTitle?: string;
  reviewerId: string;
  reviewerName?: string;
  revieweeId: string;
  rating: number;
  comment: string;
  ownerResponse: string | null;
  isReported: boolean;
  createdAt: string;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName?: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface Conversation {
  id: string;
  bookingId: string | null;
  resourceId: string | null;
  resourceTitle?: string;
  participantA: string;
  participantB: string;
  otherPartyId: string;
  otherPartyName: string;
  otherPartyUsername: string;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type:
    | 'booking_request'
    | 'booking_accepted'
    | 'booking_declined'
    | 'booking_update'
    | 'new_message'
    | 'request_match'
    | 'booking_reminder'
    | 'review_reminder'
    | 'moderation';
  title: string;
  body: string;
  linkView?: string;
  linkId?: string;
  isRead: boolean;
  createdAt: string;
}

export type ReportCategory =
  | 'suspicious_listing'
  | 'misleading_info'
  | 'harassment'
  | 'unsafe_behavior'
  | 'booking_dispute'
  | 'fraud_concern'
  | 'review_abuse';

export interface SafetyReport {
  id: string;
  reporterId: string;
  reporterName?: string;
  targetType: 'user' | 'listing' | 'review' | 'dispute';
  targetId: string;
  category: ReportCategory;
  reason: string;
  details: string;
  evidenceUrls: string[];
  status: 'open' | 'under_review' | 'resolved' | 'dismissed';
  adminNotes: string | null;
  createdAt: string;
}

export interface ModerationLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actionType: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface PlatformSettings {
  commissionPercent: number;
  featuredListingFee: number;
  businessPlanMonthly: number;
  institutionalAnnual: number;
  paymentsEnabled: boolean;
  maintenanceNotice: string;
}

