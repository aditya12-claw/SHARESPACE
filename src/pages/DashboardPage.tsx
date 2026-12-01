import React from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { WorkspaceLayout } from '../components/WorkspaceLayout';
import { ResourceCard } from '../components/ResourceCard';

export const DashboardPage: React.FC = () => {
  const {
    user,
    reliability,
    resources,
    bookings,
    requests,
    favoriteIds,
    notifications,
    recentlyViewedIds,
    demandRadar,
    navigate,
  } = useApp();

  if (!user) {
    return (
      <WorkspaceLayout title="Dashboard">
        <div />
      </WorkspaceLayout>
    );
  }

  const myListings = resources.filter((r) => r.ownerId === user.id);
  const myRequests = requests.filter((r) => r.requesterId === user.id);
  const pendingBookings = bookings.filter((b) => b.status === 'Pending');
  const activeOrAccepted = bookings.filter((b) =>
    ['Accepted', 'Handover Pending', 'Active', 'Return Pending'].includes(b.status)
  );
  const completedBookings = bookings.filter((b) => b.status === 'Completed');

  const recommended = resources
    .filter(
      (r) =>
        r.ownerId !== user.id &&
        (user.preferredCategories.length === 0 || user.preferredCategories.includes(r.category))
    )
    .slice(0, 3);

  const recentlyViewed = recentlyViewedIds
    .map((id) => resources.find((r) => r.id === id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));

  // Profile completion calculation (real fields)
  const checks = [
    Boolean(user.displayName),
    Boolean(user.bio),
    Boolean(user.cityArea),
    user.preferredCategories.length > 0,
    user.emailVerified,
  ];
  const completionPct = Math.round((checks.filter(Boolean).length / checks.length) * 100);

  const chartCategories = (demandRadar?.categoryTrends || []).slice(0, 5);
  const maxVal = Math.max(
    1,
    ...chartCategories.map((c) => Math.max(c.totalRequests, c.supplyCount))
  );

  return (
    <WorkspaceLayout
      title={`Welcome, ${user.displayName}`}
      subtitle={`${user.cityArea} · ${reliability?.tierLabel || 'Member'}`}
      action={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('create-request')}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/10 whitespace-nowrap"
          >
            New Request
          </button>
          <button
            type="button"
            onClick={() => navigate('add-resource')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Resource
          </button>
        </div>
      }
    >
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
        <button
          type="button"
          onClick={() => navigate('my-resources')}
          className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-left hover:border-violet-500/40"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">My Listings</p>
          <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {myListings.length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate('bookings')}
          className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-left hover:border-violet-500/40"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">Pending / Active</p>
          <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {pendingBookings.length + activeOrAccepted.length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate('requests', 'mine')}
          className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-left hover:border-violet-500/40"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">My Requests</p>
          <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {myRequests.length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate('favorites')}
          className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-left hover:border-violet-500/40"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">Saved Items</p>
          <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {favoriteIds.length}
          </p>
        </button>
      </div>

      {/* Profile Completion & Bookings Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Profile Completion
            </h2>
            <span className="font-mono text-xs font-semibold text-violet-600 dark:text-cyan-400 tabular-nums">
              {completionPct}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full bg-violet-600 dark:bg-cyan-400 transition-all"
              style={{ width: `${completionPct}%` }}
            />
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {user.emailVerified
              ? 'Email verified. Add a bio and preferred categories for tailored recommendations.'
              : 'Your email is not yet verified. Verify in Settings to display verified email status.'}
          </p>
          <button
            type="button"
            onClick={() => navigate('edit-profile')}
            className="text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
          >
            Update Profile
          </button>
        </div>

        {/* Interactive Supply vs Demand Chart */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Community Demand vs. Supply
            </h2>
            <button
              type="button"
              onClick={() => navigate('demand-radar')}
              className="text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
            >
              Demand Radar
            </button>
          </div>
          <div className="space-y-2.5">
            {chartCategories.map((c) => (
              <div key={c.category} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-300 truncate">{c.category}</span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {c.totalRequests} req / {c.supplyCount} avail
                  </span>
                </div>
                <div className="h-2 rounded bg-slate-100 dark:bg-white/10 flex gap-0.5 overflow-hidden">
                  <div
                    className="bg-violet-600 h-full"
                    style={{ width: `${(c.totalRequests / maxVal) * 50}%` }}
                    title={`Requests: ${c.totalRequests}`}
                  />
                  <div
                    className="bg-cyan-500 h-full"
                    style={{ width: `${(c.supplyCount / maxVal) * 50}%` }}
                    title={`Listings: ${c.supplyCount}`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Bookings & Notifications */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent Bookings ({completedBookings.length} completed)
            </h2>
            <button
              type="button"
              onClick={() => navigate('bookings')}
              className="text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
            >
              View all
            </button>
          </div>
          {bookings.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No bookings yet. Explore listings to borrow what you need.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-white/10">
              {bookings.slice(0, 4).map((b) => (
                <li key={b.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => navigate('booking-detail', b.id)}
                    className="text-left font-medium text-slate-900 dark:text-white hover:underline truncate"
                  >
                    {b.resourceTitle}
                  </button>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                    {b.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Community Activity
            </h2>
            <button
              type="button"
              onClick={() => navigate('notifications')}
              className="text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
            >
              All alerts
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No recent notifications.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-white/10">
              {notifications.slice(0, 4).map((n) => (
                <li key={n.id} className="py-2.5 text-xs">
                  <p className="font-medium text-slate-900 dark:text-white">{n.title}</p>
                  <p className="text-slate-500 dark:text-slate-400 truncate">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recommended Resources */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Recommended for You
          </h2>
          <button
            type="button"
            onClick={() => navigate('explore')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
          >
            Explore all <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {recommended.map((r) => (
            <ResourceCard key={r.id} resource={r} />
          ))}
        </div>
      </div>

      {recentlyViewed.length > 0 && (
        <div className="space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Recently Viewed
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {recentlyViewed.slice(0, 3).map((r) => (
              <ResourceCard key={r.id} resource={r} />
            ))}
          </div>
        </div>
      )}
    </WorkspaceLayout>
  );
};
