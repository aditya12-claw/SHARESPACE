import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Pause, Play, Plus, Trash2, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { resourcesService, storageService } from '../lib/supabaseServices';
import { WorkspaceLayout } from '../components/WorkspaceLayout';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ResourceVisual } from '../components/ResourceVisual';
import { FeaturedListingPayment } from '../components/FeaturedListingPayment';
import { isValidIsoDateString } from '../shared/bookingRules';
import { formatINR } from '../shared/currency';
import { RESOURCE_CATEGORIES } from '../shared/types';
import type { ItemCondition, ResourceCategory, ResourceListing } from '../shared/types';

export const MyResourcesPage: React.FC = () => {
  const { user, navigate, pushToast, refreshAll, supabaseConnected } = useApp();
  const [mine, setMine] = useState<ResourceListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<ResourceListing | null>(null);

  const loadMine = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      if (supabaseConnected) {
        const res = await resourcesService.listByOwner(user.id);
        setMine(res.ok && res.data ? res.data : []);
      } else {
        const res = await apiFetch<{ resources: ResourceListing[] }>('/api/resources?mine=1');
        setMine(res.resources);
      }
    } catch {
      setMine([]);
    } finally {
      setLoading(false);
    }
  }, [supabaseConnected, user]);

  useEffect(() => {
    if (user) loadMine();
  }, [loadMine, user]);

  const toggleStatus = async (item: ResourceListing) => {
    const nextStatus = item.status === 'active' ? 'paused' : 'active';
    try {
      if (supabaseConnected) {
        const res = await resourcesService.updateStatus(item.id, nextStatus);
        if (!res.ok) throw new Error(res.error || 'Unable to update status.');
      } else {
        await apiFetch(`/api/resources/${item.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        });
      }
      await loadMine();
      await refreshAll();
      pushToast('success', `Listing ${nextStatus === 'active' ? 'resumed' : 'paused'}.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      if (supabaseConnected) {
        const res = await resourcesService.remove(deleteTarget.id);
        if (!res.ok) throw new Error(res.error || 'Could not delete listing.');
      } else {
        await apiFetch(`/api/resources/${deleteTarget.id}`, { method: 'DELETE' });
      }
      setDeleteTarget(null);
      await loadMine();
      await refreshAll();
      pushToast('success', 'Listing deleted.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not delete listing.');
    }
  };

  return (
    <WorkspaceLayout
      title="My Resources"
      subtitle="Create, pause, edit, or manage your shared items."
      action={
        <button
          type="button"
          onClick={() => navigate('add-resource')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Add Resource
        </button>
      }
    >
      {loading ? (
        <div className="h-40 rounded-xl bg-slate-200 dark:bg-white/5 animate-pulse" />
      ) : mine.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-center space-y-3">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            You haven&apos;t listed any resources yet
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Share an unused camera, calculator, textbook, or tool with your community.
          </p>
          <button
            type="button"
            onClick={() => navigate('add-resource')}
            className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold"
          >
            List Your First Resource
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {mine.map((item) => (
            <div
              key={item.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col sm:flex-row items-start sm:items-center gap-4"
            >
              <div className="w-full sm:w-28 rounded-lg overflow-hidden shrink-0">
                <ResourceVisual
                  src={item.images[0] || 'svg:other'}
                  alt={item.title}
                  category={item.category}
                  className="w-full aspect-[4/3]"
                />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {item.category} · {item.status.toUpperCase()} · {item.isFree ? 'Free' : `${formatINR(item.pricePerDay)}/day`}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('resource-detail', item.id)}
                  className="mt-0.5 text-left font-display text-base font-semibold text-slate-900 dark:text-white hover:underline truncate block max-w-full"
                >
                  {item.title}
                </button>
                <p className="text-xs text-slate-600 dark:text-slate-400 truncate mt-0.5">
                  {item.generalLocation} · Views: {item.viewCount}
                </p>
                <FeaturedListingPayment
                  resourceId={item.id}
                  resourceTitle={item.title}
                  resourceStatus={item.status}
                  isFeatured={item.isFeatured}
                  onSuccess={async () => {
                    await loadMine();
                    await refreshAll();
                  }}
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleStatus(item)}
                  aria-label={item.status === 'active' ? `Pause ${item.title}` : `Resume ${item.title}`}
                  className="p-2 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10"
                >
                  {item.status === 'active' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('edit-resource', item.id)}
                  aria-label={`Edit ${item.title}`}
                  className="p-2 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(item)}
                  aria-label={`Delete ${item.title}`}
                  className="p-2 rounded-lg border border-slate-200 dark:border-white/15 text-rose-600 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Resource Listing"
        description={`Are you sure you want to permanently delete "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </WorkspaceLayout>
  );
};

export const ResourceFormPage: React.FC<{ mode: 'create' | 'edit' }> = ({ mode }) => {
  const { viewParam, navigate, pushToast, refreshAll, user, supabaseConnected } = useApp();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ResourceCategory>('Electronics');
  const [generalLocation, setGeneralLocation] = useState(user?.cityArea || 'North Campus');
  const [isFree, setIsFree] = useState(false);
  const [pricePerDay, setPricePerDay] = useState(120);
  const [depositAmount, setDepositAmount] = useState(250);
  const [minDurationDays, setMinDurationDays] = useState(1);
  const [maxDurationDays, setMaxDurationDays] = useState(7);
  const [condition, setCondition] = useState<ItemCondition>('Good');
  const [rules, setRules] = useState('');
  const [handoverDetails, setHandoverDetails] = useState('Campus Library main lobby');
  const [availableFrom, setAvailableFrom] = useState('2026-11-30');
  const [availableTo, setAvailableTo] = useState('2027-06-30');
  const [blockedDatesRaw, setBlockedDatesRaw] = useState('');
  const [imageUrl, setImageUrl] = useState('svg:electronics');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(mode === 'edit');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'edit' && viewParam) {
      setLoadingEdit(true);
      const load = async () => {
        if (supabaseConnected) {
          const res = await resourcesService.getById(viewParam);
          if (!res.ok || !res.data) throw new Error(res.error || 'Not found');
          return res.data;
        }
        const res = await apiFetch<{ resource: ResourceListing }>(`/api/resources/${viewParam}`);
        return res.resource;
      };
      load()
        .then((resource) => {
          setTitle(resource.title);
          setDescription(resource.description);
          setCategory(resource.category);
          setGeneralLocation(resource.generalLocation);
          setIsFree(resource.isFree);
          setPricePerDay(resource.pricePerDay);
          setDepositAmount(resource.depositAmount);
          setMinDurationDays(resource.minDurationDays);
          setMaxDurationDays(resource.maxDurationDays);
          setCondition(resource.condition);
          setRules(resource.rules);
          setHandoverDetails(resource.handoverDetails);
          setAvailableFrom(resource.availableFrom);
          setAvailableTo(resource.availableTo);
          setBlockedDatesRaw(resource.blockedDates.join(', '));
          setImageUrl(resource.images[0] || 'svg:other');
        })
        .catch(() => pushToast('error', 'Could not load listing for editing.'))
        .finally(() => setLoadingEdit(false));
    }
  }, [mode, viewParam, pushToast, supabaseConnected]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      pushToast('error', 'Image must be under 2MB.');
      return;
    }
    setUploading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (supabaseConnected && user) {
          const res = await storageService.uploadImageDataUrl({
            userId: user.id,
            dataUrl: String(reader.result),
            bucket: 'resource-images',
          });
          if (!res.ok || !res.data) throw new Error(res.error || 'Upload failed.');
          setImageUrl(res.data.url);
        } else {
          const res = await apiFetch<{ url: string }>('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({ dataUrl: String(reader.result) }),
          });
          setImageUrl(res.url);
        }
        pushToast('success', 'Image uploaded and validated.');
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Upload failed.');
      } finally {
        setUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (title.trim().length < 3) {
      setFormError('Title must be at least 3 characters.');
      return;
    }
    if (description.trim().length < 10) {
      setFormError('Description must be at least 10 characters.');
      return;
    }
    if (availableTo < availableFrom) {
      setFormError('"Available To" date must be on or after "Available From".');
      return;
    }
    if (Number(maxDurationDays) < Number(minDurationDays)) {
      setFormError('Maximum borrowing duration must be greater than or equal to minimum days.');
      return;
    }
    if (!isFree && Number(pricePerDay) < 0) {
      setFormError('Daily rate cannot be negative.');
      return;
    }
    if (Number(depositAmount) < 0) {
      setFormError('Reference deposit cannot be negative.');
      return;
    }

    const blockedDates = blockedDatesRaw
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean);
    const invalidBlocked = blockedDates.find((d) => !isValidIsoDateString(d));
    if (invalidBlocked) {
      setFormError(`Blocked date "${invalidBlocked}" must use YYYY-MM-DD format (e.g. 2026-12-15).`);
      return;
    }

    setSaving(true);

    const payload = {
      title: title.trim(),
      description: description.trim(),
      category,
      generalLocation: generalLocation.trim(),
      isFree,
      pricePerDay: isFree ? 0 : Number(pricePerDay),
      depositAmount: Number(depositAmount),
      minDurationDays: Number(minDurationDays),
      maxDurationDays: Number(maxDurationDays),
      condition,
      rules: rules.trim(),
      handoverDetails: handoverDetails.trim(),
      availableFrom,
      availableTo,
      blockedDates,
      images: [imageUrl],
    };

    try {
      if (mode === 'edit' && viewParam) {
        if (supabaseConnected) {
          const res = await resourcesService.update(viewParam, payload);
          if (!res.ok) throw new Error(res.error || 'Could not update listing.');
        } else {
          await apiFetch(`/api/resources/${viewParam}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          });
        }
        pushToast('success', 'Listing updated.');
      } else {
        if (supabaseConnected && user) {
          const res = await resourcesService.create({ ...payload, ownerId: user.id });
          if (!res.ok) throw new Error(res.error || 'Could not create listing.');
        } else {
          await apiFetch('/api/resources', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
        }
        pushToast('success', 'Resource published to the marketplace.');
      }
      await refreshAll();
      navigate('my-resources');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save listing.';
      setFormError(msg);
      pushToast('error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <WorkspaceLayout
      title={mode === 'edit' ? 'Edit Resource Listing' : 'List a Resource'}
      subtitle="Prohibited or unsafe items are blocked automatically. Never enter a private street address."
    >
      {loadingEdit ? (
        <div className="h-72 rounded-xl bg-slate-200 dark:bg-white/5 animate-pulse" />
      ) : (
      <form
        onSubmit={handleSubmit}
        className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5"
      >
        {formError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400"
          >
            {formError}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="res-title" className="block text-xs font-medium mb-1">
              Resource Title
            </label>
            <input
              id="res-title"
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Sony A7 IV Camera Body + 50mm Lens"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>

          <div>
            <label htmlFor="res-category" className="block text-xs font-medium mb-1">
              Category
            </label>
            <select
              id="res-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ResourceCategory)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            >
              {RESOURCE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="res-condition" className="block text-xs font-medium mb-1">
              Condition
            </label>
            <select
              id="res-condition"
              value={condition}
              onChange={(e) => setCondition(e.target.value as ItemCondition)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            >
              <option value="New">New</option>
              <option value="Like New">Like New</option>
              <option value="Good">Good</option>
              <option value="Fair">Fair</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="res-desc" className="block text-xs font-medium mb-1">
              Description (what is included, specs, accessories)
            </label>
            <textarea
              id="res-desc"
              rows={3}
              required
              minLength={10}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>

          <div>
            <label htmlFor="res-location" className="block text-xs font-medium mb-1">
              General Location / Campus Area
            </label>
            <input
              id="res-location"
              type="text"
              required
              value={generalLocation}
              onChange={(e) => setGeneralLocation(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>

          <div>
            <label htmlFor="res-handover" className="block text-xs font-medium mb-1">
              Public Handover Details
            </label>
            <input
              id="res-handover"
              type="text"
              value={handoverDetails}
              onChange={(e) => setHandoverDetails(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
        </div>

        {/* Pricing & Duration */}
        <div className="pt-4 border-t border-slate-100 dark:border-white/10 space-y-4">
          <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={isFree}
              onChange={(e) => setIsFree(e.target.checked)}
              className="rounded border-slate-300 text-violet-600"
            />
            Offer for free community sharing (₹0/day)
          </label>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {!isFree && (
              <div>
                <label htmlFor="res-price" className="block text-xs font-medium mb-1">
                  Daily Rate (₹/day)
                </label>
                <input
                  id="res-price"
                  type="number"
                  min={0}
                  value={pricePerDay}
                  onChange={(e) => setPricePerDay(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm tabular-nums"
                />
              </div>
            )}
            <div>
              <label htmlFor="res-deposit" className="block text-xs font-medium mb-1">
                Reference Deposit (₹)
              </label>
              <input
                id="res-deposit"
                type="number"
                min={0}
                value={depositAmount}
                onChange={(e) => setDepositAmount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="res-min-days" className="block text-xs font-medium mb-1">
                Min Days
              </label>
              <input
                id="res-min-days"
                type="number"
                min={1}
                value={minDurationDays}
                onChange={(e) => setMinDurationDays(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="res-max-days" className="block text-xs font-medium mb-1">
                Max Days
              </label>
              <input
                id="res-max-days"
                type="number"
                min={1}
                value={maxDurationDays}
                onChange={(e) => setMaxDurationDays(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Availability */}
        <div className="pt-4 border-t border-slate-100 dark:border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="res-avail-from" className="block text-xs font-medium mb-1">
              Available From
            </label>
            <input
              id="res-avail-from"
              type="date"
              required
              value={availableFrom}
              onChange={(e) => setAvailableFrom(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="res-avail-to" className="block text-xs font-medium mb-1">
              Available To
            </label>
            <input
              id="res-avail-to"
              type="date"
              required
              value={availableTo}
              onChange={(e) => setAvailableTo(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="res-blocked" className="block text-xs font-medium mb-1">
              Blocked Dates (YYYY-MM-DD, comma separated)
            </label>
            <input
              id="res-blocked"
              type="text"
              value={blockedDatesRaw}
              onChange={(e) => setBlockedDatesRaw(e.target.value)}
              placeholder="2026-12-25, 2027-01-01"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
        </div>

        {/* Image Upload & Rules */}
        <div className="pt-4 border-t border-slate-100 dark:border-white/10 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-medium">Resource Photo (JPEG/PNG/WebP, max 2MB)</label>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-white/10">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                {uploading ? 'Uploading...' : 'Upload Image'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {imageUrl.startsWith('svg:') ? 'Using category graphic' : imageUrl}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="res-rules" className="block text-xs font-medium mb-1">
              Care &amp; Borrowing Rules
            </label>
            <input
              id="res-rules"
              type="text"
              value={rules}
              onChange={(e) => setRules(e.target.value)}
              placeholder="e.g. Return clean and charged"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-white/10">
          <button
            type="button"
            onClick={() => navigate('my-resources')}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 disabled:opacity-50"
          >
            {saving ? 'Saving...' : mode === 'edit' ? 'Save Changes' : 'Publish Resource'}
          </button>
        </div>
      </form>
      )}
    </WorkspaceLayout>
  );
};
