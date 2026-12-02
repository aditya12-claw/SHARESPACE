import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Flag,
  Heart,
  MapPin,
  MessageSquare,
  Share2,
  ShieldAlert,
  Star,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatINR } from '../shared/currency';
import { apiFetch } from '../lib/api';
import {
  bookingsService,
  messagingService,
  resourcesService,
  reviewsService,
} from '../lib/supabaseServices';
import { isWithinAvailabilityWindow } from '../shared/bookingRules';
import { daysBetweenInclusive } from '../shared/matching';
import type { ResourceListing, Review } from '../shared/types';
import { ResourceVisual } from '../components/ResourceVisual';
import { PickupAreaMapSection } from '../components/CommunityMap';
import { ReportModal, VerificationBadges } from '../components/TrustSafetyComponents';

interface BookedRange {
  start_date: string;
  end_date: string;
  status: string;
}

export const ResourceDetailPage: React.FC = () => {
  const {
    viewParam,
    navigate,
    user,
    favoriteIds,
    toggleFavorite,
    pushToast,
    refreshAll,
    recordRecentlyViewed,
    supabaseConnected,
  } = useApp();

  const [resource, setResource] = useState<ResourceListing | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [bookedRanges, setBookedRanges] = useState<BookedRange[]>([]);
  const [loading, setLoading] = useState(true);

  const [startDate, setStartDate] = useState('2026-12-10');
  const [endDate, setEndDate] = useState('2026-12-12');
  const [purposeNote, setPurposeNote] = useState('');
  const [submittingBooking, setSubmittingBooking] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReviewTarget, setReportReviewTarget] = useState<{ id: string; label: string } | null>(null);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);

  const [replyTextById, setReplyTextById] = useState<Record<string, string>>({});

  useEffect(() => {
    setSelectedImageIdx(0);
  }, [viewParam]);

  useEffect(() => {
    if (!viewParam) return;
    let cancelled = false;
    setLoading(true);
    const load = async () => {
      if (supabaseConnected) {
        const res = await resourcesService.getDetail(viewParam);
        if (!res.ok || !res.data) throw new Error(res.error || 'Not found');
        return res.data;
      }
      return apiFetch<{ resource: ResourceListing; reviews: Review[]; bookedRanges: BookedRange[] }>(
        `/api/resources/${viewParam}`
      );
    };

    load()
      .then((res) => {
        if (cancelled) return;
        setResource(res.resource);
        setReviews(res.reviews);
        setBookedRanges(res.bookedRanges);
        recordRecentlyViewed(res.resource.id);
        if (
          res.resource.availableFrom > '2026-12-10' ||
          res.resource.availableTo < '2026-12-12'
        ) {
          const fromMs = new Date(`${res.resource.availableFrom}T00:00:00Z`).getTime();
          const minDays = Math.max(1, res.resource.minDurationDays || 1);
          const candidateEnd = new Date(fromMs + (minDays - 1) * 86400000)
            .toISOString()
            .slice(0, 10);
          setStartDate(res.resource.availableFrom);
          setEndDate(
            candidateEnd <= res.resource.availableTo ? candidateEnd : res.resource.availableTo
          );
        }
      })
      .catch(() => {
        if (!cancelled) setResource(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewParam, recordRecentlyViewed, supabaseConnected]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
        <div className="h-96 rounded-2xl bg-slate-200 dark:bg-white/5 animate-pulse" />
      </div>
    );
  }

  if (!resource) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Resource not found
        </h1>
        <button
          type="button"
          onClick={() => navigate('explore')}
          className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold"
        >
          Back to Explore
        </button>
      </div>
    );
  }

  const isFav = favoriteIds.includes(resource.id);
  const isOwner = user?.id === resource.ownerId;
  const days = daysBetweenInclusive(startDate, endDate);
  const estimatedCost = resource.isFree ? 0 : resource.pricePerDay * days;

  const bookingValidationError = (() => {
    if (!startDate || !endDate) return 'Please choose both pickup and return dates.';
    if (endDate < startDate) return 'Return date must be on or after the pickup date.';
    if (
      !isWithinAvailabilityWindow(
        startDate,
        endDate,
        resource.availableFrom,
        resource.availableTo,
        resource.blockedDates
      )
    ) {
      return `Dates must fall within ${resource.availableFrom} to ${resource.availableTo} without blocked dates.`;
    }
    if (days < resource.minDurationDays || days > resource.maxDurationDays) {
      return `Duration (${days}d) must be between ${resource.minDurationDays} and ${resource.maxDurationDays} days.`;
    }
    return null;
  })();

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      pushToast('info', 'Please sign in to submit a booking request.');
      navigate('login');
      return;
    }
    if (bookingValidationError) {
      pushToast('error', bookingValidationError);
      return;
    }
    setSubmittingBooking(true);
    try {
      if (supabaseConnected) {
        const res = await bookingsService.create({
          resourceId: resource.id,
          borrowerId: user.id,
          ownerId: resource.ownerId,
          pricePerDay: resource.pricePerDay,
          isFree: resource.isFree,
          depositAmount: resource.depositAmount,
          startDate,
          endDate,
          purposeNote,
        });
        if (!res.ok) throw new Error(res.error || 'Unable to submit booking.');
      } else {
        await apiFetch('/api/bookings', {
          method: 'POST',
          body: JSON.stringify({
            resourceId: resource.id,
            startDate,
            endDate,
            purposeNote,
          }),
        });
      }
      await refreshAll();
      pushToast('success', 'Booking request sent to owner.');
      navigate('bookings');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to submit booking.');
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleMessageOwner = async () => {
    if (!user) {
      pushToast('info', 'Sign in to message the owner.');
      navigate('login');
      return;
    }
    try {
      if (supabaseConnected) {
        const res = await messagingService.createOrGetConversation({
          actorId: user.id,
          recipientId: resource.ownerId,
          resourceId: resource.id,
        });
        if (!res.ok || !res.data) throw new Error(res.error || 'Could not start conversation.');
        navigate('messages', res.data.conversationId);
      } else {
        const res = await apiFetch<{ conversationId: string }>('/api/conversations', {
          method: 'POST',
          body: JSON.stringify({ recipientId: resource.ownerId, resourceId: resource.id }),
        });
        navigate('messages', res.conversationId);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not start conversation.');
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?resource=${resource.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      pushToast('success', 'Resource link copied to clipboard.');
    } catch {
      pushToast('info', 'Copy link from your browser address bar.');
    }
  };

  const handleReplyReview = async (reviewId: string) => {
    const body = replyTextById[reviewId]?.trim();
    if (!body) return;
    try {
      if (supabaseConnected) {
        const res = await reviewsService.respond(reviewId, body);
        if (!res.ok) throw new Error(res.error || 'Could not publish response.');
      } else {
        await apiFetch(`/api/reviews/${reviewId}/respond`, {
          method: 'POST',
          body: JSON.stringify({ response: body }),
        });
      }
      setReviews((prev) =>
        prev.map((r) => (r.id === reviewId ? { ...r, ownerResponse: body } : r))
      );
      setReplyTextById((prev) => ({ ...prev, [reviewId]: '' }));
      pushToast('success', 'Response published.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not publish response.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => navigate('explore')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back to Explore
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
            Share
          </button>
          <button
            type="button"
            onClick={() => toggleFavorite(resource.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} aria-hidden="true" />
            {isFav ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            onClick={() => (user ? setReportOpen(true) : navigate('login'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-rose-500"
          >
            <Flag className="w-3.5 h-3.5" aria-hidden="true" />
            Report
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Image + Details + Reviews */}
        <div className="lg:col-span-7 space-y-8">
          <div className="space-y-3">
            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
              <ResourceVisual
                src={resource.images[selectedImageIdx] || resource.images[0] || 'svg:other'}
                alt={resource.title}
                category={resource.category}
                className="w-full aspect-[4/3]"
              />
            </div>
            {resource.images.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {resource.images.map((img, idx) => (
                  <button
                    key={`${img}-${idx}`}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    aria-label={`View image ${idx + 1}`}
                    className={`w-20 shrink-0 rounded-lg overflow-hidden border-2 transition-colors ${
                      idx === selectedImageIdx
                        ? 'border-violet-500'
                        : 'border-slate-200 dark:border-white/10 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <ResourceVisual
                      src={img}
                      alt={`${resource.title} preview ${idx + 1}`}
                      category={resource.category}
                      className="w-full aspect-[4/3]"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {resource.category} · Condition: {resource.condition} · Min {resource.minDurationDays}d / Max {resource.maxDurationDays}d
              {resource.isDemo ? ' · Demo Sample Listing' : ''}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              {resource.title}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-violet-500" aria-hidden="true" />
              General area: {resource.generalLocation} (exact meetup spot shared after approval)
            </p>
            <p className="text-base text-slate-700 dark:text-slate-300 leading-relaxed">
              {resource.description}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200 dark:border-white/10">
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Sharing Rules</h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                {resource.rules || 'Handle with care and return on time.'}
              </p>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Handover Details</h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                {resource.handoverDetails || 'Public community meetup point agreed in chat.'}
              </p>
            </div>
          </div>

          <PickupAreaMapSection
            generalLocation={resource.generalLocation}
            resourceCategory={resource.category}
          />

          {/* Owner & Explainable Reliability */}
          <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <UserCheck className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => navigate('profile', resource.ownerId)}
                  className="font-display text-base font-semibold text-slate-900 dark:text-white hover:underline"
                >
                  {resource.ownerName}
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  @{resource.ownerUsername}
                </span>
              </div>
              <VerificationBadges
                emailVerified={Boolean(resource.ownerEmailVerified)}
                phoneVerified={Boolean(resource.ownerPhoneVerified)}
                identityVerified={Boolean(resource.ownerIdentityVerified)}
                isDemo={Boolean(resource.ownerIsDemo)}
                compact
              />
              {resource.ownerReliability && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {resource.ownerReliability.tierLabel} · {resource.ownerReliability.explanation}
                </p>
              )}
            </div>
            {!isOwner && (
              <button
                type="button"
                onClick={handleMessageOwner}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                Message Owner
              </button>
            )}
          </div>

          {/* Verified Reviews */}
          <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Verified Transaction Reviews ({reviews.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Strictly from completed bookings
              </span>
            </div>
            {reviews.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No completed-booking reviews yet for this listing.
              </p>
            ) : (
              <div className="space-y-4">
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {rev.reviewerName}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">
                          Verified Booking
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {rev.createdAt.slice(0, 10)}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1 font-mono text-amber-500 tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-amber-500" aria-hidden="true" />
                          {rev.rating}/5
                        </span>
                        {user?.id !== rev.reviewerId && (
                          <button
                            type="button"
                            onClick={() =>
                              user
                                ? setReportReviewTarget({
                                    id: rev.id,
                                    label: `Review by ${rev.reviewerName || 'member'}`,
                                  })
                                : navigate('login')
                            }
                            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-rose-500"
                          >
                            <Flag className="w-3 h-3" aria-hidden="true" />
                            Report
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300">{rev.comment}</p>
                    {rev.ownerResponse ? (
                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-white/10 text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">Owner reply: </span>
                        {rev.ownerResponse}
                      </div>
                    ) : (
                      isOwner && (
                        <div className="mt-2 flex gap-2">
                          <input
                            type="text"
                            value={replyTextById[rev.id] || ''}
                            onChange={(e) =>
                              setReplyTextById((prev) => ({ ...prev, [rev.id]: e.target.value }))
                            }
                            placeholder="Write an owner response..."
                            className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-transparent text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleReplyReview(rev.id)}
                            className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-semibold"
                          >
                            Reply
                          </button>
                        </div>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Availability & Booking Card */}
        <aside className="lg:col-span-5 p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5 lg:sticky lg:top-24">
          <div className="flex items-baseline justify-between border-b border-slate-100 dark:border-white/10 pb-4">
            <div className="tabular-nums">
              {resource.isFree ? (
                <span className="font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                  Free Sharing
                </span>
              ) : (
                <span className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  ${formatINR(resource.pricePerDay)}
                  <span className="text-sm font-normal text-slate-500 dark:text-slate-400"> / day</span>
                </span>
              )}
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Deposit: ${formatINR(resource.depositAmount)}
            </span>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <p className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
              <Calendar className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
              Availability window: {resource.availableFrom} to {resource.availableTo}
            </p>
            {bookedRanges.length > 0 && (
              <p className="text-amber-600 dark:text-amber-400">
                Reserved dates:{' '}
                {bookedRanges.map((b) => `${b.start_date}–${b.end_date}`).join(', ')}
              </p>
            )}
          </div>

          {isOwner ? (
            <div className="p-4 rounded-xl bg-slate-100 dark:bg-white/5 space-y-3">
              <p className="text-sm text-slate-700 dark:text-slate-300">
                This is your listing. Manage availability or pause it anytime.
              </p>
              <button
                type="button"
                onClick={() => navigate('edit-resource', resource.id)}
                className="w-full py-2.5 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500"
              >
                Edit Listing
              </button>
            </div>
          ) : (
            <form onSubmit={handleBookingSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="book-start" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pickup Date
                  </label>
                  <input
                    id="book-start"
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="book-end" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Return Date
                  </label>
                  <input
                    id="book-end"
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="book-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Purpose &amp; Handover Note
                </label>
                <textarea
                  id="book-note"
                  rows={3}
                  value={purposeNote}
                  onChange={(e) => setPurposeNote(e.target.value)}
                  placeholder="Briefly share what you need it for and preferred public meetup time."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
                />
              </div>

              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-white/5 space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Duration</span>
                  <span>{days} day{days === 1 ? '' : 's'}</span>
                </div>
                <div className="flex justify-between font-semibold text-slate-900 dark:text-white">
                  <span>Estimated Total</span>
                  <span>{resource.isFree ? `${formatINR(0)} (Free)` : formatINR(estimatedCost)}</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  No real money is processed on SHARESPACE right now. Handover terms are agreed directly.
                </p>
              </div>

              {bookingValidationError && (
                <p
                  role="alert"
                  className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2"
                >
                  {bookingValidationError}
                </p>
              )}

              <button
                type="submit"
                disabled={submittingBooking || Boolean(bookingValidationError)}
                className="w-full py-3 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 disabled:opacity-50 transition-colors"
              >
                {submittingBooking ? 'Submitting Request...' : 'Request to Book'}
              </button>
            </form>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-white/10 flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldAlert className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Meet in well-lit public places (campus libraries, community hubs). Inspect condition before confirming handover.
            </span>
          </div>
        </aside>
      </div>

      <ReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        targetType="listing"
        targetId={resource.id}
        targetLabel={resource.title}
        defaultCategory="suspicious_listing"
        pushToast={pushToast}
      />

      <ReportModal
        open={Boolean(reportReviewTarget)}
        onClose={() => setReportReviewTarget(null)}
        targetType="review"
        targetId={reportReviewTarget?.id || ''}
        targetLabel={reportReviewTarget?.label || ''}
        defaultCategory="review_abuse"
        pushToast={pushToast}
      />
    </div>
  );
};
