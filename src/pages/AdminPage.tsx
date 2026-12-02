import React, { useEffect, useState } from 'react';
import { CheckCircle2, History, Shield, ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { adminSupabaseService, earlyAccessService } from '../lib/supabaseServices';
import type { EarlyAccessSignupSummary } from '../lib/supabaseServices';
import { WorkspaceLayout } from '../components/WorkspaceLayout';
import { VerificationBadges } from '../components/TrustSafetyComponents';
import type {
  CommunityRequest,
  ModerationLogEntry,
  PlatformSettings,
  ResourceListing,
  RestrictionLevel,
  SafetyReport,
  UserProfile,
} from '../shared/types';

interface AdminOverviewData {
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
}

type AdminTab = 'analytics' | 'users' | 'resources' | 'requests' | 'bookings' | 'moderation' | 'early-access' | 'settings';
type ModerationFilter = 'all' | 'user' | 'listing' | 'dispute' | 'reviews' | 'history';

export const AdminPage: React.FC = () => {
  const { user, supabaseConnected, pushToast, refreshAll } = useApp();
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>('analytics');
  const [modFilter, setModFilter] = useState<ModerationFilter>('all');
  const [adminNotesById, setAdminNotesById] = useState<Record<string, string>>({});
  const [settingsDraft, setSettingsDraft] = useState<PlatformSettings | null>(null);
  const [earlyAccessSignups, setEarlyAccessSignups] = useState<EarlyAccessSignupSummary[]>([]);

  const loadOverview = async () => {
    try {
      if (supabaseConnected) {
        if (user?.role !== 'admin') {
          setError('Protected administrator role is required in Supabase (admin_roles table).');
          setData(null);
          return;
        }
        const res = await adminSupabaseService.getOverview();
        if (!res.ok || !res.data) {
          throw new Error(res.error || 'Admin authorization required.');
        }
        setData(res.data);
        setSettingsDraft(res.data.settings);
        const waitlist = await earlyAccessService.listForAdmin();
        setEarlyAccessSignups(waitlist.ok && waitlist.data ? waitlist.data : []);
        setError(null);
        return;
      }

      const res = await apiFetch<AdminOverviewData>('/api/admin/overview');
      setData(res);
      setSettingsDraft(res.settings);
      const waitlist = await apiFetch<{ signups: EarlyAccessSignupSummary[] }>('/api/admin/early-access');
      setEarlyAccessSignups(waitlist.signups || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin authorization required.');
      setData(null);
    }
  };

  useEffect(() => {
    if (user) loadOverview();
  }, [user, supabaseConnected]);

  if (!user || error) {
    return (
      <WorkspaceLayout title="Admin Console">
        <div className="p-8 rounded-xl border border-rose-500/30 bg-rose-500/5 text-center space-y-2">
          <Shield className="w-8 h-8 text-rose-500 mx-auto" aria-hidden="true" />
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Protected Administrator Area
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {error || 'Server-side administrator role is required to view this console.'}
          </p>
        </div>
      </WorkspaceLayout>
    );
  }

  if (!data) {
    return (
      <WorkspaceLayout title="Admin Console">
        <div className="h-64 rounded-xl bg-slate-200 dark:bg-white/5 animate-pulse" />
      </WorkspaceLayout>
    );
  }

  const toggleSuspend = async (u: UserProfile & { isSuspended: boolean }) => {
    try {
      if (supabaseConnected) {
        const res = await adminSupabaseService.setUserSuspension(
          user.id,
          user.displayName,
          u.id,
          !u.isSuspended
        );
        if (!res.ok) throw new Error(res.error || 'Failed.');
      } else {
        await apiFetch(`/api/admin/users/${u.id}/suspend`, {
          method: 'PATCH',
          body: JSON.stringify({ suspend: !u.isSuspended }),
        });
      }
      await loadOverview();
      pushToast('success', `User ${u.isSuspended ? 'restored' : 'suspended'}.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed.');
    }
  };

  const updateRestriction = async (u: UserProfile, restrictionLevel: RestrictionLevel) => {
    try {
      const note = `${supabaseConnected ? 'Moderation' : 'Demo moderation'} standing set to ${restrictionLevel} by ${user.displayName}`;
      if (supabaseConnected) {
        const res = await adminSupabaseService.setUserRestriction(
          user.id,
          user.displayName,
          u.id,
          restrictionLevel,
          note
        );
        if (!res.ok) throw new Error(res.error || 'Could not update restriction.');
      } else {
        await apiFetch(`/api/admin/users/${u.id}/restrict`, {
          method: 'PATCH',
          body: JSON.stringify({
            restrictionLevel,
            note,
          }),
        });
      }
      await loadOverview();
      pushToast('success', `Standing set to "${restrictionLevel}" for ${u.displayName}.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not update restriction.');
    }
  };

  const moderateListing = async (id: string, status: 'active' | 'paused' | 'removed') => {
    try {
      if (supabaseConnected) {
        const res = await adminSupabaseService.moderateListing(
          user.id,
          user.displayName,
          id,
          status
        );
        if (!res.ok) throw new Error(res.error || 'Failed to update listing.');
      } else {
        await apiFetch(`/api/admin/resources/${id}/moderate`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        });
      }
      await loadOverview();
      await refreshAll();
      pushToast('success', `Listing set to ${status}.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed.');
    }
  };

  const updateReport = async (id: string, status: SafetyReport['status']) => {
    const customNote = adminNotesById[id]?.trim() || `Reviewed by ${user.displayName}`;
    try {
      if (supabaseConnected) {
        const res = await adminSupabaseService.updateReport(
          user.id,
          user.displayName,
          id,
          status,
          customNote
        );
        if (!res.ok) throw new Error(res.error || 'Could not update report.');
      } else {
        await apiFetch(`/api/admin/reports/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status,
            adminNotes: customNote,
          }),
        });
      }
      await loadOverview();
      pushToast('success', `Report marked ${status}.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed.');
    }
  };

  const clearReviewFlag = async (id: string) => {
    try {
      if (supabaseConnected) {
        const res = await adminSupabaseService.clearReviewFlag(user.id, user.displayName, id);
        if (!res.ok) throw new Error(res.error || 'Could not clear flag.');
      } else {
        await apiFetch(`/api/admin/reviews/${id}/clear-flag`, { method: 'PATCH' });
      }
      await loadOverview();
      pushToast('success', 'Review flag cleared.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed.');
    }
  };

  const deleteReview = async (id: string) => {
    try {
      if (supabaseConnected) {
        const res = await adminSupabaseService.deleteReview(user.id, user.displayName, id);
        if (!res.ok) throw new Error(res.error || 'Could not delete review.');
      } else {
        await apiFetch(`/api/admin/reviews/${id}`, { method: 'DELETE' });
      }
      await loadOverview();
      pushToast('success', 'Review removed.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed.');
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    try {
      if (supabaseConnected) {
        const res = await adminSupabaseService.updatePlatformSettings(
          user.id,
          user.displayName,
          settingsDraft
        );
        if (!res.ok) throw new Error(res.error || 'Could not save configuration.');
      } else {
        await apiFetch('/api/admin/settings', {
          method: 'PATCH',
          body: JSON.stringify(settingsDraft),
        });
      }
      await loadOverview();
      await refreshAll();
      pushToast('success', 'Platform settings saved.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed.');
    }
  };

  return (
    <WorkspaceLayout
      title="Admin Console"
      subtitle="Live database metrics and server-authorized moderation controls."
    >
      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
        {(
          [
            ['analytics', 'Analytics'],
            ['users', `Users (${data.users.length})`],
            ['resources', `Resources (${data.listings.length})`],
            ['requests', `Requests (${data.requests.length})`],
            ['bookings', `Bookings (${data.bookings.length})`],
            ['moderation', `Reports & Reviews (${data.analytics.openReportsCount})`],
            ['early-access', `Early Access (${earlyAccessSignups.length})`],
            ['settings', 'Settings'],
          ] as [AdminTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === id
                ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
            {[
              ['Total Users', data.analytics.totalUsers],
              ['Active Users', data.analytics.activeUsers],
              ['Listings', data.analytics.totalListings],
              ['Booking Requests', data.analytics.bookingRequests],
              ['Completed Bookings', data.analytics.completedBookings],
              ['Unfulfilled Requests', data.analytics.unfulfilledRequests],
              ['Open Reports', data.analytics.openReportsCount],
              ['Categories', data.categories.length],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]"
              >
                <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
                  {val}
                </p>
              </div>
            ))}
          </div>

          <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Popular Categories (Live DB Count)
            </h2>
            <div className="space-y-2">
              {data.analytics.popularCategories.map((c) => (
                <div key={c.category} className="flex items-center justify-between text-xs">
                  <span>{c.category}</span>
                  <span className="font-mono font-semibold tabular-nums">{c.count} active</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-3">
          <div className="p-3 rounded-lg bg-slate-100 dark:bg-white/5 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
            <span>
              {supabaseConnected
                ? 'Live Moderation Controls: apply warning, posting/booking restriction, or suspension via RLS-enforced admin role.'
                : 'Demo Moderation Controls: apply warning, posting/booking restriction, or suspension to demo accounts.'}
            </span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-violet-600/15 text-violet-600 dark:text-cyan-400 font-semibold">
              {supabaseConnected ? 'ADMIN MODERATION' : 'DEMO MODERATION'}
            </span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                <tr>
                  <th className="p-3">Member</th>
                  <th className="p-3">Verification</th>
                  <th className="p-3">Role</th>
                  <th className="p-3">Standing</th>
                  <th className="p-3 text-right">Restriction / Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td className="p-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{u.displayName}</p>
                      <p className="text-slate-500">{u.email} · {u.cityArea}</p>
                    </td>
                    <td className="p-3">
                      <VerificationBadges
                        emailVerified={u.emailVerified}
                        phoneVerified={u.phoneVerified}
                        identityVerified={u.identityVerified}
                        isDemo={u.isDemo}
                        compact
                      />
                    </td>
                    <td className="p-3 font-mono">{u.role}</td>
                    <td className="p-3 capitalize font-medium">
                      {u.isSuspended ? 'Suspended' : u.restrictionLevel || 'none'}
                    </td>
                    <td className="p-3 text-right">
                      {u.id !== user.id && (
                        <div className="inline-flex items-center gap-2">
                          <select
                            value={u.restrictionLevel || (u.isSuspended ? 'suspended' : 'none')}
                            onChange={(e) =>
                              updateRestriction(u, e.target.value as RestrictionLevel)
                            }
                            aria-label={`Set restriction level for ${u.displayName}`}
                            className="px-2 py-1 rounded border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
                          >
                            <option value="none">Active (None)</option>
                            <option value="warning">Warning</option>
                            <option value="restricted">Restricted (No Post/Book)</option>
                            <option value="suspended">Suspended</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => toggleSuspend(u)}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-white/15 font-medium"
                          >
                            {u.isSuspended ? 'Restore' : 'Suspend'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'resources' && (
        <div className="space-y-3">
          {data.listings.map((l) => (
            <div
              key={l.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">{l.title}</p>
                <p className="text-slate-500">
                  {l.category} · Owner: {l.ownerName} · Status: {l.status}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => moderateListing(l.id, 'active')}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-white/15"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => moderateListing(l.id, 'paused')}
                  className="px-2.5 py-1 rounded border border-amber-500/40 text-amber-500"
                >
                  Pause
                </button>
                <button
                  type="button"
                  onClick={() => moderateListing(l.id, 'removed')}
                  className="px-2.5 py-1 rounded border border-rose-500/40 text-rose-500"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'requests' && (
        <div className="space-y-3">
          {data.requests.map((r) => (
            <div
              key={r.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-xs flex justify-between items-center"
            >
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">{r.title}</p>
                <p className="text-slate-500">
                  {r.category} · {r.generalLocation} · Status: {r.status}
                </p>
              </div>
              <span className="font-mono tabular-nums">{r.urgency}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'bookings' && (
        <div className="space-y-3">
          {data.bookings.map((b) => (
            <div
              key={b.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-xs flex flex-wrap justify-between gap-2"
            >
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">{b.resourceTitle}</p>
                <p className="text-slate-500">
                  {b.borrowerName} &rarr; {b.ownerName} · {b.startDate} to {b.endDate}
                </p>
              </div>
              <span className="font-mono font-semibold">{b.status}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'moderation' && (
        <div className="space-y-6">
          {/* Sub-filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', `All Reports (${data.reports.length})`],
                  ['user', `User Reports (${data.reports.filter((r) => r.targetType === 'user').length})`],
                  ['listing', `Listing Reports (${data.reports.filter((r) => r.targetType === 'listing').length})`],
                  ['dispute', `Disputes (${data.reports.filter((r) => r.targetType === 'dispute').length})`],
                  ['reviews', `Reviews (${data.reviews.length})`],
                  ['history', `Moderation History (${data.moderationLogs.length})`],
                ] as [ModerationFilter, string][]
              ).map(([fid, label]) => (
                <button
                  key={fid}
                  type="button"
                  onClick={() => setModFilter(fid)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    modFilter === fid
                      ? 'bg-violet-600 border-violet-600 text-white'
                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-mono text-cyan-600 dark:text-cyan-400">
              {supabaseConnected ? 'LIVE SAFETY MODERATION QUEUE' : 'DEMO SAFETY MODERATION QUEUE'}
            </span>
          </div>

          {/* Reports & Disputes List */}
          {['all', 'user', 'listing', 'dispute'].includes(modFilter) && (
            <div className="space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-500" aria-hidden="true" />
                Reports &amp; Disputes Queue
              </h2>
              {data.reports
                .filter((rep) => modFilter === 'all' || rep.targetType === modFilter)
                .map((rep) => (
                  <div
                    key={rep.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3 text-xs"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 font-mono uppercase text-[10px] font-semibold">
                            {rep.targetType}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 font-mono text-[10px]">
                            {rep.category}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold ${
                              rep.status === 'resolved'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : rep.status === 'dismissed'
                                  ? 'bg-slate-200 dark:bg-white/10 text-slate-500'
                                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {rep.status}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            {rep.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                        <p className="font-semibold text-slate-900 dark:text-white text-sm">
                          {rep.reason}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400">
                          Reporter: {rep.reporterName} · Target ID: <span className="font-mono">{rep.targetId}</span>
                        </p>
                        <p className="text-slate-700 dark:text-slate-300">{rep.details}</p>
                        {rep.adminNotes && (
                          <p className="text-[11px] text-cyan-600 dark:text-cyan-400">
                            Admin Note: {rep.adminNotes}
                          </p>
                        )}
                        {rep.evidenceUrls && rep.evidenceUrls.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {rep.evidenceUrls.map((url, idx) => (
                              <a
                                key={`${url}-${idx}`}
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="block w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-white/15"
                              >
                                <img
                                  src={url}
                                  alt={`Report evidence ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 sm:min-w-[230px]">
                        <input
                          type="text"
                          value={adminNotesById[rep.id] ?? rep.adminNotes ?? ''}
                          onChange={(e) =>
                            setAdminNotesById((prev) => ({ ...prev, [rep.id]: e.target.value }))
                          }
                          placeholder="Moderator note..."
                          aria-label={`Moderator note for report ${rep.id}`}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateReport(rep.id, 'under_review')}
                            className="px-2.5 py-1 rounded border border-amber-500/40 text-amber-600 dark:text-amber-400 font-medium"
                          >
                            Under Review
                          </button>
                          <button
                            type="button"
                            onClick={() => updateReport(rep.id, 'resolved')}
                            className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            onClick={() => updateReport(rep.id, 'dismissed')}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-white/15"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          )}

          {/* Reviews Moderation */}
          {(modFilter === 'all' || modFilter === 'reviews') && (
            <div className="space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Reviews Moderation
              </h2>
              {data.reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {rev.resourceTitle} · {rev.rating}/5 by {rev.reviewerName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {rev.createdAt.slice(0, 10)}
                      </span>
                      {rev.isReported && (
                        <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-mono text-[10px] font-semibold">
                          FLAGGED
                        </span>
                      )}
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{rev.comment}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {rev.isReported && (
                      <button
                        type="button"
                        onClick={() => clearReviewFlag(rev.id)}
                        className="px-3 py-1 rounded border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 font-medium inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Clear Flag
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteReview(rev.id)}
                      className="px-3 py-1 rounded border border-rose-500/40 text-rose-500"
                    >
                      Delete Review
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Chronological Moderation History */}
          {(modFilter === 'all' || modFilter === 'history') && (
            <div className="space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                Moderation History ({data.moderationLogs.length})
              </h2>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] divide-y divide-slate-100 dark:divide-white/10">
                {data.moderationLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {log.summary}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 font-mono text-[11px] mt-0.5">
                        {log.actionType} · Target: {log.targetType}:{log.targetId} · By {log.actorName}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {log.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'settings' && settingsDraft && (
        <form
          onSubmit={saveSettings}
          className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Platform Pricing Configuration (Future Monetization Architecture)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Payments are currently disabled. These INR amounts are reference prices only until a payment gateway is verified.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label htmlFor="set-comm" className="block font-medium mb-1">
                Booking Commission (%)
              </label>
              <input
                id="set-comm"
                type="number"
                min={0}
                max={30}
                value={settingsDraft.commissionPercent}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, commissionPercent: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="set-feat" className="block font-medium mb-1">
                Featured Listing Fee (₹, one-time)
              </label>
              <input
                id="set-feat"
                type="number"
                min={0}
                max={100}
                value={settingsDraft.featuredListingFee}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, featuredListingFee: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="set-biz" className="block font-medium mb-1">
                Business Subscription (₹/month)
              </label>
              <input
                id="set-biz"
                type="number"
                min={0}
                max={500}
                value={settingsDraft.businessPlanMonthly}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, businessPlanMonthly: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="set-inst" className="block font-medium mb-1">
                Institutional Partnership (₹/year)
              </label>
              <input
                id="set-inst"
                type="number"
                min={0}
                max={5000}
                value={settingsDraft.institutionalAnnual}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, institutionalAnnual: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] tabular-nums"
              />
            </div>
          </div>
          <div>
            <label htmlFor="set-notice" className="block text-xs font-medium mb-1">
              Community Notice Banner (optional)
            </label>
            <input
              id="set-notice"
              type="text"
              value={settingsDraft.maintenanceNotice}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, maintenanceNotice: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500"
          >
            Save Configuration
          </button>
        </form>
      )}

      {tab === 'early-access' && (
        <section className="space-y-4">
          <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-1">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Early Access Interest
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Private contact details from people who consented to SHARESPACE launch updates. Only administrator accounts can view this list.
            </p>
          </div>
          {earlyAccessSignups.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-center text-sm text-slate-500 dark:text-slate-400">
              No early access signups yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-white/5 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="p-3">Email</th>
                    <th className="p-3">City / Campus</th>
                    <th className="p-3">Interest</th>
                    <th className="p-3">Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {earlyAccessSignups.map((signup) => (
                    <tr key={signup.id} className="border-t border-slate-200 dark:border-white/10">
                      <td className="p-3 font-medium text-slate-900 dark:text-white">{signup.email}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">{signup.cityArea}</td>
                      <td className="p-3 capitalize text-slate-600 dark:text-slate-300">{signup.interest}</td>
                      <td className="p-3 text-slate-500 dark:text-slate-400 tabular-nums">
                        {new Date(signup.createdAt).toLocaleDateString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </WorkspaceLayout>
  );
};
