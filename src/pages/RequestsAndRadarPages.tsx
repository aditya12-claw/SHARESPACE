import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Radio, Search, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatINR } from '../shared/currency';
import { apiFetch } from '../lib/api';
import { requestsService } from '../lib/supabaseServices';
import { ResourceVisual } from '../components/ResourceVisual';
import { RESOURCE_CATEGORIES } from '../shared/types';
import type { CommunityRequest, ItemCondition, ResourceCategory, UrgencyLevel } from '../shared/types';
import type { ResourceMatchResult } from '../shared/matching';

export const RequestsBoardPage: React.FC = () => {
  const { requests, navigate, user, viewParam } = useApp();
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | 'mine'>(() =>
    viewParam === 'mine' ? 'mine' : 'all'
  );

  useEffect(() => {
    if (viewParam === 'mine') {
      setOwnershipFilter('mine');
    }
  }, [viewParam]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return requests.filter((r) => {
      if (ownershipFilter === 'mine' && (!user || r.requesterId !== user.id)) return false;
      if (catFilter !== 'All' && r.category !== catFilter) return false;
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (q && !`${r.title} ${r.description} ${r.generalLocation}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [requests, ownershipFilter, user, query, catFilter, statusFilter]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
            Community Request Board
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Post what you need temporarily or inspect Smart Matches against existing listings.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('demand-radar')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-cyan-500/40 text-cyan-600 dark:text-cyan-400 text-sm font-semibold hover:bg-cyan-500/10 whitespace-nowrap"
          >
            <Radio className="w-4 h-4" aria-hidden="true" />
            Demand Radar
          </button>
          <button
            type="button"
            onClick={() => navigate(user ? 'create-request' : 'signup')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Create Request
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-3">
        {user && (
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 p-1">
            <button
              type="button"
              onClick={() => setOwnershipFilter('all')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                ownershipFilter === 'all'
                  ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All Requests
            </button>
            <button
              type="button"
              onClick={() => setOwnershipFilter('mine')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                ownershipFilter === 'mine'
                  ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              My Requests ({requests.filter((r) => r.requesterId === user.id).length})
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search requests..."
              aria-label="Search requests"
              className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0D1424] text-sm"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            aria-label="Filter requests by category"
            className="px-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0D1424] text-sm"
          >
            <option value="All">All Categories</option>
            {RESOURCE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter requests by status"
            className="px-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0D1424] text-sm"
          >
            <option value="All">All Statuses</option>
            <option value="Open">Open</option>
            <option value="Matching">Matching</option>
            <option value="Matched">Matched</option>
            <option value="Fulfilled">Fulfilled</option>
          </select>
        </div>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-center space-y-3">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {ownershipFilter === 'mine'
              ? "You haven't posted any matching requests yet"
              : 'No community requests match your filters'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCatFilter('All');
                setStatusFilter('All');
                setOwnershipFilter('all');
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-sm font-medium"
            >
              Show All Requests
            </button>
            <button
              type="button"
              onClick={() => navigate(user ? 'create-request' : 'signup')}
              className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold"
            >
              Create Request
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filtered.map((req) => (
            <article
              key={req.id}
              className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {req.category} · {req.status} · {req.urgency}
                  {req.isDemo ? ' · Demo Request' : ''}
                </p>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {req.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                  {req.description}
                </p>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                  {req.generalLocation} · {req.neededFrom} to {req.neededTo} ·{' '}
                  {req.wantsFreeOnly ? 'Free only' : `Up to ${formatINR(req.maxBudgetPerDay)}/day`}
                </span>
                <button
                  type="button"
                  onClick={() => navigate('request-detail', req.id)}
                  className="font-semibold text-violet-600 dark:text-cyan-400 hover:underline shrink-0 ml-2"
                >
                  View Matches
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] p-6 sm:p-7 space-y-5">
        <div className="max-w-3xl space-y-2">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            How community borrowing requests work
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Use the SHARESPACE request board when you need an item for a short period but cannot find a suitable listing yet. A clear request helps nearby students, neighbours and campus members understand what you need.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <article className="space-y-2">
            <h3 className="font-semibold text-sm text-slate-900 dark:text-white">1. Describe the item</h3>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Choose a category and explain the item, intended use and condition you would accept. Add a city or campus area rather than a private home address.
            </p>
          </article>
          <article className="space-y-2">
            <h3 className="font-semibold text-sm text-slate-900 dark:text-white">2. Set dates and budget</h3>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Enter the dates you need it, how urgent the request is and your maximum daily budget. You can also say that you only want free-to-borrow items.
            </p>
          </article>
          <article className="space-y-2">
            <h3 className="font-semibold text-sm text-slate-900 dark:text-white">3. Review possible matches</h3>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Check the suggested listings and their availability before contacting an owner. Confirm item condition, deposit expectations and a safe public handover point before agreeing.
            </p>
          </article>
        </div>

        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-white/10 pt-4">
          Safety reminder: keep exact addresses, identity documents and sensitive contact details private. Arrange handovers in a public, well-lit place and report suspicious requests or listings.
        </p>
      </section>
    </div>
  );
};

export const CreateRequestPage: React.FC = () => {
  const { user, navigate, pushToast, refreshAll, supabaseConnected } = useApp();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ResourceCategory>('Cameras');
  const [description, setDescription] = useState('');
  const [generalLocation, setGeneralLocation] = useState(user?.cityArea || 'North Campus');
  const [neededFrom, setNeededFrom] = useState('2026-12-08');
  const [neededTo, setNeededTo] = useState('2026-12-10');
  const [wantsFreeOnly, setWantsFreeOnly] = useState(false);
  const [maxBudgetPerDay, setMaxBudgetPerDay] = useState(15);
  const [preferredCondition, setPreferredCondition] = useState<ItemCondition>('Good');
  const [urgency, setUrgency] = useState<UrgencyLevel>('This Week');
  const [additionalDetails, setAdditionalDetails] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-sm">Sign in to post a community request.</p>
        <button
          type="button"
          onClick={() => navigate('login')}
          className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold"
        >
          Sign In
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (title.trim().length < 3) {
      setFormError('Request title must be at least 3 characters.');
      return;
    }
    if (description.trim().length < 10) {
      setFormError('Description must be at least 10 characters.');
      return;
    }
    if (neededTo < neededFrom) {
      setFormError('"Needed To" date must be on or after "Needed From".');
      return;
    }
    if (!wantsFreeOnly && Number(maxBudgetPerDay) <= 0) {
      setFormError('Please specify a positive daily budget or select Free sharing only.');
      return;
    }

    setSaving(true);
    const payload = {
      title: title.trim(),
      category,
      description: description.trim(),
      generalLocation: generalLocation.trim(),
      neededFrom,
      neededTo,
      wantsFreeOnly,
      maxBudgetPerDay: wantsFreeOnly ? 0 : Number(maxBudgetPerDay),
      preferredCondition,
      urgency,
      additionalDetails: additionalDetails.trim(),
    };
    try {
      let createdId = '';
      if (supabaseConnected) {
        const res = await requestsService.create({ ...payload, requesterId: user.id });
        if (!res.ok || !res.data) throw new Error(res.error || 'Unable to post request.');
        createdId = res.data.id;
      } else {
        const res = await apiFetch<{ request: CommunityRequest }>('/api/requests', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        createdId = res.request.id;
      }
      await refreshAll();
      pushToast('success', 'Request posted and matched against active listings.');
      navigate('request-detail', createdId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to post request.';
      setFormError(msg);
      pushToast('error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <button
        type="button"
        onClick={() => navigate('requests')}
        className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back to Request Board
      </button>

      <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
        Request a Resource
      </h1>

      <form
        onSubmit={handleSubmit}
        className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4"
      >
        {formError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400"
          >
            {formError}
          </div>
        )}
        <div>
          <label htmlFor="req-title" className="block text-xs font-medium mb-1">
            What do you need?
          </label>
          <input
            id="req-title"
            type="text"
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Mirrorless Camera for weekend film project"
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="req-cat" className="block text-xs font-medium mb-1">
              Category
            </label>
            <select
              id="req-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ResourceCategory)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            >
              {RESOURCE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="req-loc" className="block text-xs font-medium mb-1">
              General Location
            </label>
            <input
              id="req-loc"
              type="text"
              required
              value={generalLocation}
              onChange={(e) => setGeneralLocation(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="req-desc" className="block text-xs font-medium mb-1">
            Description
          </label>
          <textarea
            id="req-desc"
            rows={3}
            required
            minLength={10}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label htmlFor="req-from" className="block text-xs font-medium mb-1">
              Needed From
            </label>
            <input
              id="req-from"
              type="date"
              required
              value={neededFrom}
              onChange={(e) => setNeededFrom(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="req-to" className="block text-xs font-medium mb-1">
              Needed To
            </label>
            <input
              id="req-to"
              type="date"
              required
              value={neededTo}
              onChange={(e) => setNeededTo(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="req-cond" className="block text-xs font-medium mb-1">
              Preferred Condition
            </label>
            <select
              id="req-cond"
              value={preferredCondition}
              onChange={(e) => setPreferredCondition(e.target.value as ItemCondition)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            >
              <option value="Fair">Fair+</option>
              <option value="Good">Good+</option>
              <option value="Like New">Like New+</option>
              <option value="New">New</option>
            </select>
          </div>
          <div>
            <label htmlFor="req-urgency" className="block text-xs font-medium mb-1">
              Urgency
            </label>
            <select
              id="req-urgency"
              value={urgency}
              onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            >
              <option value="Flexible">Flexible</option>
              <option value="This Week">This Week</option>
              <option value="Urgent">Urgent</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={wantsFreeOnly}
              onChange={(e) => setWantsFreeOnly(e.target.checked)}
            />
            Free sharing only
          </label>
          {!wantsFreeOnly && (
            <div className="flex items-center gap-2 text-sm">
              <label htmlFor="req-budget">Max Budget (₹/day):</label>
              <input
                id="req-budget"
                type="number"
                min={1}
                value={maxBudgetPerDay}
                onChange={(e) => setMaxBudgetPerDay(Number(e.target.value))}
                className="w-24 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] tabular-nums"
              />
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 disabled:opacity-50"
        >
          {saving ? 'Matching...' : 'Post Request & Find Matches'}
        </button>
      </form>
    </div>
  );
};

export const RequestDetailPage: React.FC = () => {
  const { viewParam, navigate, user, pushToast, refreshAll, supabaseConnected } = useApp();
  const [request, setRequest] = useState<CommunityRequest | null>(null);
  const [matches, setMatches] = useState<ResourceMatchResult[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!viewParam) return;
    setLoading(true);
    const load = async () => {
      if (supabaseConnected) {
        const res = await requestsService.getMatches(viewParam);
        if (!res.ok || !res.data) throw new Error(res.error || 'Not found');
        return res.data;
      }
      return apiFetch<{ request: CommunityRequest; matches: ResourceMatchResult[] }>(
        `/api/requests/${viewParam}/matches`
      );
    };
    load()
      .then((res) => {
        setRequest(res.request);
        setMatches(res.matches);
      })
      .catch(() => setRequest(null))
      .finally(() => setLoading(false));
  }, [viewParam, supabaseConnected]);

  const handleMarkStatus = async (status: string) => {
    if (!request) return;
    try {
      if (supabaseConnected) {
        const res = await requestsService.updateStatus(
          request.id,
          status as CommunityRequest['status']
        );
        if (!res.ok) throw new Error(res.error || 'Could not update request status.');
      } else {
        await apiFetch(`/api/requests/${request.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        });
      }
      setRequest({ ...request, status: status as CommunityRequest['status'] });
      await refreshAll();
      pushToast('success', `Request marked ${status}.`);
    } catch {
      pushToast('error', 'Could not update request status.');
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12">
        <div className="h-64 rounded-xl bg-slate-200 dark:bg-white/5 animate-pulse" />
      </div>
    );
  }

  if (!request) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <p>Request not found.</p>
      </div>
    );
  }

  const isRequester = user?.id === request.requesterId;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('requests')}
          className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back to Requests
        </button>
        {user && (
          <button
            type="button"
            onClick={() => navigate('requests', 'mine')}
            className="text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
          >
            View in My Requests
          </button>
        )}
      </div>

      <div className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {request.category} · {request.status} · {request.urgency} · {request.generalLocation}
          </p>
          {isRequester && request.status !== 'Fulfilled' && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleMarkStatus('Fulfilled')}
                className="px-3 py-1 rounded-md bg-emerald-600 text-white text-xs font-semibold"
              >
                Mark Fulfilled
              </button>
              <button
                type="button"
                onClick={() => handleMarkStatus('Cancelled')}
                className="px-3 py-1 rounded-md border border-slate-300 dark:border-white/15 text-xs"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          {request.title}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">{request.description}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          Needed: {request.neededFrom} to {request.neededTo} · Budget:{' '}
          {request.wantsFreeOnly ? 'Free only' : `Up to ${formatINR(request.maxBudgetPerDay)}/day`}
        </p>
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-cyan-500" aria-hidden="true" />
            Smart Matching Results ({matches.length})
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Transparent rule-based scoring (category, keywords, location, dates, budget)
          </span>
        </div>

        {matches.length === 0 ? (
          <div className="p-8 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-center space-y-2">
            <p className="font-medium text-slate-900 dark:text-white">
              No active listings currently match all criteria
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              This unfulfilled demand automatically surfaces on Demand Radar for nearby owners.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {matches.map((m) => (
              <div
                key={m.resource.id}
                className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col md:flex-row gap-5 items-start md:items-center"
              >
                <div className="w-full md:w-36 rounded-lg overflow-hidden shrink-0">
                  <ResourceVisual
                    src={m.resource.images[0] || 'svg:other'}
                    alt={m.resource.title}
                    category={m.resource.category}
                    className="w-full aspect-[4/3]"
                  />
                </div>
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      {m.resource.title}
                    </h3>
                    <span className="font-mono text-sm font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
                      {m.score}% match
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {m.resource.generalLocation} · Estimated cost for {m.daysRequested} days:{' '}
                    {m.estimatedTotalCost === 0 ? 'Free' : formatINR(m.estimatedTotalCost)}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Why it matches: {m.reasons.join(' · ')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('resource-detail', m.resource.id)}
                  className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500 whitespace-nowrap shrink-0"
                >
                  Open Listing
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const DemandRadarPage: React.FC = () => {
  const { demandRadar, navigate, user } = useApp();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 flex items-center gap-1.5">
            <Radio className="w-4 h-4" aria-hidden="true" />
            DEMAND RADAR · PRIVACY-PRESERVING AGGREGATION
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900 dark:text-white">
            What Your Community Needs Most
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Real aggregated counts from open and unfulfilled requests. Individual user identities are never exposed.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate(user ? 'add-resource' : 'signup')}
          className="px-4 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 whitespace-nowrap shrink-0"
        >
          List an Item in High Demand
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Open / Matching Requests</p>
          <p className="mt-1 font-display text-3xl font-bold text-slate-900 dark:text-white">
            {demandRadar?.totalOpenRequests ?? 0}
          </p>
        </div>
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Currently Unfulfilled (Needs Supply)</p>
          <p className="mt-1 font-display text-3xl font-bold text-amber-500">
            {demandRadar?.unfulfilledRequests ?? 0}
          </p>
        </div>
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Demand Areas</p>
          <p className="mt-1 font-display text-3xl font-bold text-cyan-500">
            {demandRadar?.areaTrends.length ?? 0}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Category Demand vs. Available Listings
          </h2>
          <div className="space-y-3">
            {(demandRadar?.categoryTrends || []).map((cat) => (
              <div key={cat.category} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{cat.category}</span>
                  <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {cat.unfulfilledCount} unfulfilled · {cat.supplyCount} listed
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden flex">
                  <div
                    className="bg-violet-600 h-full"
                    style={{ width: `${Math.min(100, cat.unfulfilledCount * 22)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Frequently Requested Items
          </h2>
          <ul className="divide-y divide-slate-100 dark:divide-white/10">
            {(demandRadar?.topRequestedItems || []).map((item) => (
              <li key={item.term} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-white truncate">{item.term}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.category} · Highest demand in {item.topArea}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400 tabular-nums shrink-0">
                  {item.count} req
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
