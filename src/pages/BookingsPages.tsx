import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Flag,
  MessageSquare,
  ShieldCheck,
  Star,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatINR } from '../shared/currency';
import { apiFetch } from '../lib/api';
import {
  bookingsService,
  messagingService,
  reviewsService,
  storageService,
} from '../lib/supabaseServices';
import { WorkspaceLayout } from '../components/WorkspaceLayout';
import { ResourceVisual } from '../components/ResourceVisual';
import { ReportModal } from '../components/TrustSafetyComponents';
import { DEFAULT_CONDITION_CHECKLIST } from '../shared/bookingRules';
import type { Booking, BookingConditionChecklist } from '../shared/types';

export const BookingsListPage: React.FC = () => {
  const { bookings, user, navigate } = useApp();
  const [roleFilter, setRoleFilter] = useState<'all' | 'borrower' | 'owner'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'active' | 'completed'>('all');

  if (!user) {
    return (
      <WorkspaceLayout title="My Bookings">
        <div />
      </WorkspaceLayout>
    );
  }

  const filtered = bookings.filter((b) => {
    if (roleFilter === 'borrower' && b.borrowerId !== user.id) return false;
    if (roleFilter === 'owner' && b.ownerId !== user.id) return false;
    if (statusFilter === 'pending' && b.status !== 'Pending') return false;
    if (
      statusFilter === 'active' &&
      !['Accepted', 'Handover Pending', 'Active', 'Return Pending'].includes(b.status)
    ) {
      return false;
    }
    if (statusFilter === 'completed' && b.status !== 'Completed') return false;
    return true;
  });

  return (
    <WorkspaceLayout
      title="My Bookings & Safety History"
      subtitle="Track requests, two-party handover/return confirmations, condition logs, and completed transactions."
      action={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
            {(['all', 'borrower', 'owner'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setRoleFilter(tab)}
                className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                  roleFilter === tab
                    ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab === 'all' ? 'All' : tab === 'borrower' ? 'Borrowing' : 'Lending'}
              </button>
            ))}
          </div>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'pending' | 'active' | 'completed')
            }
            aria-label="Filter bookings by status"
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D1424] text-xs font-medium"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="active">In Progress / Active</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      }
    >
      {filtered.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-center space-y-3">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No bookings in this view
          </p>
          <button
            type="button"
            onClick={() => navigate('explore')}
            className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold"
          >
            Explore Resources
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="space-y-4">
            {filtered.map((b) => {
              const isOwner = b.ownerId === user.id;
              return (
                <div
                  key={b.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-20 rounded-lg overflow-hidden shrink-0">
                      <ResourceVisual
                        src={b.resourceImage || 'svg:other'}
                        alt={b.resourceTitle || 'Resource'}
                        category="Other"
                        className="w-full aspect-[4/3]"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isOwner ? `Borrower: ${b.borrowerName}` : `Owner: ${b.ownerName}`} ·{' '}
                        <span className="font-semibold text-violet-600 dark:text-cyan-400">
                          {b.status}
                        </span>
                        {b.isDemo ? ' · DEMO' : ''}
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate('booking-detail', b.id)}
                        className="mt-0.5 text-left font-display text-base font-semibold text-slate-900 dark:text-white hover:underline truncate block max-w-full"
                      >
                        {b.resourceTitle}
                      </button>
                      <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                        {b.startDate} to {b.endDate} ({b.totalDays} days) ·{' '}
                        {b.estimatedTotal === 0 ? 'Free' : formatINR(b.estimatedTotal)}
                        {b.depositAmount > 0 ? ` · Deposit Ref: ${formatINR(b.depositAmount)}` : ''}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                        Handover: B {b.handoverBorrowerConfirmed ? '✓' : '·'} / O{' '}
                        {b.handoverOwnerConfirmed ? '✓' : '·'} · Return: B{' '}
                        {b.returnBorrowerConfirmed ? '✓' : '·'} / O{' '}
                        {b.returnOwnerConfirmed ? '✓' : '·'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('booking-detail', b.id)}
                    className="px-4 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/10 whitespace-nowrap shrink-0"
                  >
                    Manage Booking
                  </button>
                </div>
              );
            })}
          </div>

          {/* Transaction & Safety Ledger */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                Transaction &amp; Confirmation History ({filtered.length})
              </h2>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Reference amounts only — no live payments active
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-500 border-b border-slate-200 dark:border-white/10">
                  <tr>
                    <th className="p-3">Reference</th>
                    <th className="p-3">Resource</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Est. Total</th>
                    <th className="p-3">Deposit Ref</th>
                    <th className="p-3">Confirmations</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                  {filtered.map((b) => {
                    const isOwner = b.ownerId === user.id;
                    return (
                      <tr key={`tx-${b.id}`}>
                        <td className="p-3 font-mono text-[11px] text-slate-500">
                          {b.id.slice(0, 12)}
                        </td>
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => navigate('booking-detail', b.id)}
                            className="font-medium text-slate-900 dark:text-white hover:underline text-left"
                          >
                            {b.resourceTitle}
                          </button>
                        </td>
                        <td className="p-3">{isOwner ? 'Owner' : 'Borrower'}</td>
                        <td className="p-3">{b.estimatedTotal === 0 ? formatINR(0) : formatINR(b.estimatedTotal)}</td>
                        <td className="p-3">{formatINR(b.depositAmount)}</td>
                        <td className="p-3 font-mono text-[11px]">
                          H:{b.handoverBorrowerConfirmed && b.handoverOwnerConfirmed ? '2/2' : b.handoverBorrowerConfirmed || b.handoverOwnerConfirmed ? '1/2' : '0/2'} · R:{b.returnBorrowerConfirmed && b.returnOwnerConfirmed ? '2/2' : b.returnBorrowerConfirmed || b.returnOwnerConfirmed ? '1/2' : '0/2'}
                        </td>
                        <td className="p-3 font-semibold">{b.status}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </WorkspaceLayout>
  );
};

export const BookingDetailPage: React.FC = () => {
  const { viewParam, bookings, user, navigate, pushToast, refreshAll, supabaseConnected } = useApp();
  const [actionLoading, setActionLoading] = useState(false);
  const [disputeReason, setDisputeReason] = useState('Item condition / damage concern');
  const [disputeNote, setDisputeNote] = useState('');
  const [disputeEvidence, setDisputeEvidence] = useState<string[]>([]);
  const [showDisputeBox, setShowDisputeBox] = useState(false);

  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reportReviewOpen, setReportReviewOpen] = useState(false);

  const booking: Booking | undefined = bookings.find((b) => b.id === viewParam);

  const [checklist, setChecklist] = useState<BookingConditionChecklist>(
    booking?.conditionChecklist ?? DEFAULT_CONDITION_CHECKLIST
  );
  const [handoverPhotos, setHandoverPhotos] = useState<string[]>(booking?.handoverPhotos ?? []);
  const [returnPhotos, setReturnPhotos] = useState<string[]>(booking?.returnPhotos ?? []);
  const [savingSafety, setSavingSafety] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState<'handover' | 'return' | 'dispute' | null>(null);

  useEffect(() => {
    if (!booking) return;
    setChecklist(booking.conditionChecklist ?? DEFAULT_CONDITION_CHECKLIST);
    setHandoverPhotos(booking.handoverPhotos ?? []);
    setReturnPhotos(booking.returnPhotos ?? []);
  }, [booking]);

  if (!user || !booking) {
    return (
      <WorkspaceLayout title="Booking Details">
        <div className="p-8 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">Booking record not found.</p>
          <button
            type="button"
            onClick={() => navigate('bookings')}
            className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold"
          >
            Back to Bookings
          </button>
        </div>
      </WorkspaceLayout>
    );
  }

  const isOwner = booking.ownerId === user.id;
  const isBorrower = booking.borrowerId === user.id;
  const otherId = isOwner ? booking.borrowerId : booking.ownerId;

  const runAction = async (
    action: 'accept' | 'decline' | 'cancel' | 'confirm_handover' | 'confirm_return' | 'dispute',
    note = '',
    extra: { reason?: string; evidenceUrls?: string[] } = {}
  ) => {
    setActionLoading(true);
    try {
      if (supabaseConnected) {
        const res = await bookingsService.performAction({
          bookingId: booking.id,
          actorId: user.id,
          actorRole: user.role,
          action,
          note,
          reason: extra.reason,
          evidenceUrls: extra.evidenceUrls,
        });
        if (!res.ok) throw new Error(res.error || 'Action failed.');
      } else {
        await apiFetch(`/api/bookings/${booking.id}/action`, {
          method: 'POST',
          body: JSON.stringify({ action, note, ...extra }),
        });
      }
      await refreshAll();
      setShowDisputeBox(false);
      setDisputeNote('');
      setDisputeEvidence([]);
      pushToast('success', 'Booking status updated.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleUploadSafetyPhoto = (
    target: 'handover' | 'return' | 'dispute',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(target);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        let uploadedUrl = '';
        if (supabaseConnected) {
          const res = await storageService.uploadImageDataUrl({
            userId: user.id,
            dataUrl: String(reader.result),
            bucket: target === 'dispute' ? 'safety-evidence' : 'resource-images',
          });
          if (!res.ok || !res.data) throw new Error(res.error || 'Upload failed.');
          uploadedUrl = res.data.url;
        } else {
          const res = await apiFetch<{ url: string }>('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({ dataUrl: String(reader.result) }),
          });
          uploadedUrl = res.url;
        }
        if (target === 'handover') {
          setHandoverPhotos((prev) => [...prev.slice(0, 5), uploadedUrl]);
        } else if (target === 'return') {
          setReturnPhotos((prev) => [...prev.slice(0, 5), uploadedUrl]);
        } else {
          setDisputeEvidence((prev) => [...prev.slice(0, 3), uploadedUrl]);
        }
        pushToast('success', 'Condition/evidence photo uploaded.');
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Upload failed.');
      } finally {
        setUploadingPhoto(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveConditionSafety = async () => {
    setSavingSafety(true);
    try {
      if (supabaseConnected) {
        const res = await bookingsService.updateSafetyChecklist({
          bookingId: booking.id,
          actorId: user.id,
          conditionChecklist: checklist,
          handoverPhotos,
          returnPhotos,
        });
        if (!res.ok) throw new Error(res.error || 'Could not save condition record.');
      } else {
        await apiFetch(`/api/bookings/${booking.id}/safety`, {
          method: 'PATCH',
          body: JSON.stringify({
            conditionChecklist: checklist,
            handoverPhotos,
            returnPhotos,
          }),
        });
      }
      await refreshAll();
      pushToast('success', 'Condition checklist and photos saved.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not save condition record.');
    } finally {
      setSavingSafety(false);
    }
  };

  const handleOpenChat = async () => {
    try {
      if (supabaseConnected) {
        const res = await messagingService.createOrGetConversation({
          actorId: user.id,
          recipientId: otherId,
          resourceId: booking.resourceId,
        });
        if (!res.ok || !res.data) throw new Error(res.error || 'Could not open messages.');
        navigate('messages', res.data.conversationId);
      } else {
        const res = await apiFetch<{ conversationId: string }>('/api/conversations', {
          method: 'POST',
          body: JSON.stringify({ recipientId: otherId, resourceId: booking.resourceId }),
        });
        navigate('messages', res.conversationId);
      }
    } catch {
      pushToast('error', 'Could not open messages.');
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reviewComment.trim().length < 5) {
      pushToast('error', 'Please enter at least 5 characters for your review.');
      return;
    }
    setReviewSubmitting(true);
    try {
      if (supabaseConnected) {
        const res = await reviewsService.submit({
          bookingId: booking.id,
          resourceId: booking.resourceId,
          reviewerId: user.id,
          revieweeId: booking.ownerId,
          rating,
          comment: reviewComment.trim(),
        });
        if (!res.ok) throw new Error(res.error || 'Could not submit review.');
      } else {
        await apiFetch('/api/reviews', {
          method: 'POST',
          body: JSON.stringify({
            bookingId: booking.id,
            rating,
            comment: reviewComment.trim(),
          }),
        });
      }
      setReviewSubmitted(true);
      await refreshAll();
      pushToast('success', 'Verified review published!');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not submit review.');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const isTerminalIssue = ['Declined', 'Cancelled', 'Disputed'].includes(booking.status);
  const currentStepIdx = (() => {
    switch (booking.status) {
      case 'Pending':
        return 0;
      case 'Accepted':
      case 'Handover Pending':
        return 1;
      case 'Active':
      case 'Return Pending':
        return 2;
      case 'Completed':
        return 3;
      default:
        return 0;
    }
  })();
  const workflowSteps = [
    { key: 'requested', label: 'Requested' },
    { key: 'handover', label: 'Handover' },
    { key: 'active', label: 'Active' },
    { key: 'completed', label: 'Completed' },
  ];

  const bookingConfirmed = !['Pending', 'Declined', 'Cancelled'].includes(booking.status);

  return (
    <WorkspaceLayout
      title={booking.resourceTitle || 'Booking Details'}
      subtitle={`Status: ${booking.status} · ${booking.startDate} to ${booking.endDate}${booking.isDemo ? ' · DEMO RECORD' : ''}`}
      action={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate('safety')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
            Safety Center
          </button>
          <button
            type="button"
            onClick={handleOpenChat}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            Open Chat
          </button>
        </div>
      }
    >
      {/* Workflow Progress Stepper */}
      <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4">
        {isTerminalIssue ? (
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 dark:text-white">Workflow Status</span>
            <span className="px-2.5 py-1 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold">
              {booking.status}
            </span>
          </div>
        ) : (
          <ol className="grid grid-cols-4 gap-2 sm:gap-4" aria-label="Booking progress">
            {workflowSteps.map((step, idx) => {
              const done = idx < currentStepIdx || (idx === 3 && currentStepIdx === 3);
              const active = idx === currentStepIdx && !done;
              return (
                <li key={step.key} className="space-y-1.5">
                  <div
                    className={`h-1.5 rounded-full transition-colors ${
                      done
                        ? 'bg-cyan-500'
                        : active
                          ? 'bg-violet-500'
                          : 'bg-slate-200 dark:bg-white/10'
                    }`}
                  />
                  <div className="flex items-center gap-1 text-[11px] sm:text-xs font-medium">
                    <span
                      className={
                        done
                          ? 'text-cyan-600 dark:text-cyan-400 font-semibold'
                          : active
                            ? 'text-violet-600 dark:text-violet-400 font-semibold'
                            : 'text-slate-400 dark:text-slate-500'
                      }
                    >
                      {idx + 1}. {step.label}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {/* Dual-Participant Confirmation Matrix */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-white/10 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5 space-y-1">
            <p className="font-semibold text-slate-900 dark:text-white">1. Booking Confirmation</p>
            <p className="text-slate-600 dark:text-slate-400">
              Borrower: <span className="text-emerald-600 dark:text-emerald-400 font-medium">Requested</span>
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              Owner:{' '}
              <span
                className={`font-medium ${
                  bookingConfirmed
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : booking.status === 'Pending'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {bookingConfirmed ? 'Confirmed' : booking.status}
              </span>
            </p>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5 space-y-1">
            <p className="font-semibold text-slate-900 dark:text-white">2. Handover Confirmation</p>
            <p className="text-slate-600 dark:text-slate-400">
              Borrower:{' '}
              <span
                className={`font-medium ${
                  booking.handoverBorrowerConfirmed
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500'
                }`}
              >
                {booking.handoverBorrowerConfirmed ? 'Confirmed' : 'Pending'}
              </span>
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              Owner:{' '}
              <span
                className={`font-medium ${
                  booking.handoverOwnerConfirmed
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500'
                }`}
              >
                {booking.handoverOwnerConfirmed ? 'Confirmed' : 'Pending'}
              </span>
            </p>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5 space-y-1">
            <p className="font-semibold text-slate-900 dark:text-white">3. Return Confirmation</p>
            <p className="text-slate-600 dark:text-slate-400">
              Borrower:{' '}
              <span
                className={`font-medium ${
                  booking.returnBorrowerConfirmed
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500'
                }`}
              >
                {booking.returnBorrowerConfirmed ? 'Confirmed' : 'Pending'}
              </span>
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              Owner:{' '}
              <span
                className={`font-medium ${
                  booking.returnOwnerConfirmed
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500'
                }`}
              >
                {booking.returnOwnerConfirmed ? 'Confirmed' : 'Pending'}
              </span>
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Booking Summary &amp; Transaction Reference
          </h2>
          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5 tabular-nums">
            <p>
              Reference ID: <span className="font-mono text-slate-900 dark:text-slate-200">{booking.id}</span>
            </p>
            <p>Your Role: {isOwner ? 'Resource Owner' : 'Borrower'}</p>
            <p>Counterparty: {isOwner ? booking.borrowerName : booking.ownerName}</p>
            <p>Dates: {booking.startDate} to {booking.endDate} ({booking.totalDays} days)</p>
            <p>
              Estimated Reference Total:{' '}
              {booking.estimatedTotal === 0 ? `${formatINR(0)} (Free)` : formatINR(booking.estimatedTotal)}
            </p>
            <p>
              Deposit Reference: ${formatINR(booking.depositAmount)} (no payment processed online)
            </p>
            <p>Purpose: {booking.purposeNote || 'Not specified'}</p>
            <p className="text-[11px] font-mono text-slate-500">
              Logged: {booking.createdAt.slice(0, 16).replace('T', ' ')}
            </p>
          </div>

          {/* Workflow Action Buttons */}
          <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex flex-wrap gap-2">
            {isOwner && booking.status === 'Pending' && (
              <>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => runAction('accept')}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500"
                >
                  Accept Booking
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => runAction('decline')}
                  className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500"
                >
                  Decline
                </button>
              </>
            )}

            {['Pending', 'Accepted', 'Handover Pending'].includes(booking.status) && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => runAction('cancel')}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium"
              >
                Cancel Booking
              </button>
            )}

            {['Accepted', 'Handover Pending'].includes(booking.status) && (
              <button
                type="button"
                disabled={
                  actionLoading ||
                  (isOwner ? booking.handoverOwnerConfirmed : booking.handoverBorrowerConfirmed)
                }
                onClick={() => runAction('confirm_handover')}
                className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500 disabled:opacity-50"
              >
                {(isOwner ? booking.handoverOwnerConfirmed : booking.handoverBorrowerConfirmed)
                  ? 'Handover Confirmed (Waiting Other Party)'
                  : 'Confirm Handover'}
              </button>
            )}

            {['Active', 'Return Pending'].includes(booking.status) && (
              <button
                type="button"
                disabled={
                  actionLoading ||
                  (isOwner ? booking.returnOwnerConfirmed : booking.returnBorrowerConfirmed)
                }
                onClick={() => runAction('confirm_return')}
                className="px-4 py-2 rounded-lg bg-cyan-600 text-white text-xs font-semibold hover:bg-cyan-500 disabled:opacity-50"
              >
                {(isOwner ? booking.returnOwnerConfirmed : booking.returnBorrowerConfirmed)
                  ? 'Return Confirmed (Waiting Other Party)'
                  : 'Confirm Return'}
              </button>
            )}

            {['Handover Pending', 'Active', 'Return Pending'].includes(booking.status) && (
              <button
                type="button"
                onClick={() => setShowDisputeBox((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-amber-500/40 text-amber-600 dark:text-amber-400 text-xs font-medium"
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                Report Dispute
              </button>
            )}
          </div>

          {showDisputeBox && (
            <div className="p-3.5 rounded-lg bg-slate-100 dark:bg-white/5 space-y-2.5 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">
                Open a Booking Dispute (Logged to Admin Moderation)
              </p>
              <select
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                aria-label="Dispute category"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
              >
                <option value="Item condition / damage concern">Item condition / damage concern</option>
                <option value="Late or missed handover / return">Late or missed handover / return</option>
                <option value="Missing accessories or parts">Missing accessories or parts</option>
                <option value="Safety or conduct concern">Safety or conduct concern</option>
              </select>
              <textarea
                rows={2}
                value={disputeNote}
                onChange={(e) => setDisputeNote(e.target.value)}
                placeholder="Describe the dispute or return issue for Admin review (min 5 chars)..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 dark:border-white/15 cursor-pointer bg-white dark:bg-[#070B14]">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {uploadingPhoto === 'dispute' ? 'Uploading...' : 'Attach Evidence Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleUploadSafetyPhoto('dispute', e)}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  disabled={actionLoading || uploadingPhoto === 'dispute'}
                  onClick={() => {
                    if (disputeNote.trim().length < 5) {
                      pushToast('error', 'Please describe the issue in at least 5 characters.');
                      return;
                    }
                    runAction('dispute', disputeNote.trim(), {
                      reason: disputeReason,
                      evidenceUrls: disputeEvidence,
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold disabled:opacity-50"
                >
                  Submit Dispute
                </button>
              </div>
              {disputeEvidence.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {disputeEvidence.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="relative w-12 h-12 rounded overflow-hidden border border-slate-300 dark:border-white/15">
                      <img src={url} alt={`Dispute evidence ${idx + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        aria-label={`Remove dispute evidence ${idx + 1}`}
                        onClick={() => setDisputeEvidence((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 p-0.5 bg-black/70 text-white rounded"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Timeline */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Booking Timeline
          </h2>
          <ol className="space-y-3">
            {(booking.events || []).map((ev) => (
              <li key={ev.id} className="flex items-start gap-3 text-xs">
                <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{ev.eventType}</p>
                  {ev.note && <p className="text-slate-600 dark:text-slate-400">{ev.note}</p>}
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                    {ev.actorName} · {ev.createdAt.slice(0, 16).replace('T', ' ')}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Item Condition Checklist & Optional Condition Photos */}
      <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-cyan-500" aria-hidden="true" />
              Handover &amp; Return Condition Checklist
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Both participants can log shared condition notes and optional inspection photos before confirming handover or return.
            </p>
          </div>
          <button
            type="button"
            disabled={savingSafety || uploadingPhoto !== null}
            onClick={handleSaveConditionSafety}
            className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {savingSafety ? 'Saving Record...' : 'Save Checklist & Photos'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
          {/* Handover Inspection */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5 space-y-3">
            <h3 className="font-semibold text-slate-900 dark:text-white">Handover Inspection</h3>
            <div className="space-y-2">
              {[
                ['itemMatchesDescription', 'Item matches listing description and condition'],
                ['accessoriesComplete', 'Cables, batteries, cases, and accessories included'],
                ['functionalCheckPassed', 'Basic power / mechanical check passed at meetup'],
                ['returnWindowAgreed', 'Return meetup time and public spot agreed'],
              ].map(([key, label]) => {
                const field = key as keyof Pick<
                  BookingConditionChecklist,
                  'itemMatchesDescription' | 'accessoriesComplete' | 'functionalCheckPassed' | 'returnWindowAgreed'
                >;
                return (
                  <label key={key} className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={Boolean(checklist[field])}
                      onChange={(e) =>
                        setChecklist((prev) => ({ ...prev, [field]: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-violet-600"
                    />
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>
            <div>
              <label htmlFor="handover-cond-notes" className="block font-medium mb-1">
                Handover Condition Notes (optional)
              </label>
              <textarea
                id="handover-cond-notes"
                rows={2}
                value={checklist.handoverConditionNotes}
                onChange={(e) =>
                  setChecklist((prev) => ({ ...prev, handoverConditionNotes: e.target.value }))
                }
                placeholder="Note any pre-existing scuffs, battery %, or accessories checked..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
                  Handover Photos (Optional)
                </span>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] cursor-pointer">
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  {uploadingPhoto === 'handover' ? 'Uploading...' : 'Add Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingPhoto !== null}
                    onChange={(e) => handleUploadSafetyPhoto('handover', e)}
                    className="hidden"
                  />
                </label>
              </div>
              {handoverPhotos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {handoverPhotos.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-white/15">
                      <img src={url} alt={`Handover condition ${idx + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        aria-label={`Remove handover photo ${idx + 1}`}
                        onClick={() => setHandoverPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/70 text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Return Inspection */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5 space-y-3">
            <h3 className="font-semibold text-slate-900 dark:text-white">Return Inspection</h3>
            <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(checklist.returnConditionMatch)}
                onChange={(e) =>
                  setChecklist((prev) => ({ ...prev, returnConditionMatch: e.target.checked }))
                }
                className="rounded border-slate-300 text-cyan-600"
              />
              <span>Returned in same working condition with all accessories</span>
            </label>
            <div>
              <label htmlFor="return-cond-notes" className="block font-medium mb-1">
                Return Condition Notes (optional)
              </label>
              <textarea
                id="return-cond-notes"
                rows={2}
                value={checklist.returnConditionNotes}
                onChange={(e) =>
                  setChecklist((prev) => ({ ...prev, returnConditionNotes: e.target.value }))
                }
                placeholder="Confirm return inspection status or note any wear..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-violet-500" aria-hidden="true" />
                  Return Photos (Optional)
                </span>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] cursor-pointer">
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  {uploadingPhoto === 'return' ? 'Uploading...' : 'Add Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingPhoto !== null}
                    onChange={(e) => handleUploadSafetyPhoto('return', e)}
                    className="hidden"
                  />
                </label>
              </div>
              {returnPhotos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {returnPhotos.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-white/15">
                      <img src={url} alt={`Return condition ${idx + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        aria-label={`Remove return photo ${idx + 1}`}
                        onClick={() => setReturnPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/70 text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Verified Review Section (Strictly Completed Bookings) */}
      {booking.status === 'Completed' && booking.existingReview && (
        <div className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Verified Transaction Review
              </h2>
              <span className="text-[11px] font-mono text-slate-500">
                {booking.existingReview.createdAt.slice(0, 10)}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-amber-500 tabular-nums">
                <Star className="w-4 h-4 fill-amber-500" aria-hidden="true" />
                {booking.existingReview.rating}/5
              </span>
              <button
                type="button"
                onClick={() => setReportReviewOpen(true)}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-500"
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                Report Review
              </button>
            </div>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {booking.existingReview.comment}
          </p>
          {booking.existingReview.ownerResponse && (
            <div className="pt-2.5 border-t border-slate-100 dark:border-white/10 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Owner reply:{' '}
              </span>
              {booking.existingReview.ownerResponse}
            </div>
          )}
          <ReportModal
            open={reportReviewOpen}
            onClose={() => setReportReviewOpen(false)}
            targetType="review"
            targetId={booking.existingReview.id}
            targetLabel={`Review on ${booking.resourceTitle || 'booking'}`}
            defaultCategory="review_abuse"
            pushToast={pushToast}
          />
        </div>
      )}

      {booking.status === 'Completed' &&
        isBorrower &&
        !booking.existingReview &&
        !reviewSubmitted && (
          <form
            onSubmit={handleReviewSubmit}
            className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4"
          >
            <div className="flex items-center gap-2">
              <Star className="w-5 h-5 text-amber-500" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Leave a Verified Transaction Review
              </h2>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <label htmlFor="review-rating">Rating:</label>
              <select
                id="review-rating"
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14]"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} Star{n === 1 ? '' : 's'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="review-comment" className="block text-xs font-medium mb-1">
                Your Experience
              </label>
              <textarea
                id="review-comment"
                rows={3}
                required
                minLength={5}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share condition accuracy, communication, and handover experience..."
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={reviewSubmitting}
              className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500 disabled:opacity-50"
            >
              {reviewSubmitting ? 'Submitting...' : 'Submit Verified Review'}
            </button>
          </form>
        )}

      {booking.status !== 'Completed' && (
        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          Reviews unlock strictly after both parties confirm handover and return.
        </p>
      )}
    </WorkspaceLayout>
  );
};
