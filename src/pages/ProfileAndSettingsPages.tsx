import React, { useEffect, useState } from 'react';
import { Ban, Database, Flag, ShieldAlert, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getSupabaseClientConfig } from '../lib/supabase';
import { profilesService, safetyService, storageService } from '../lib/supabaseServices';
import { WorkspaceLayout } from '../components/WorkspaceLayout';
import { ResourceCard } from '../components/ResourceCard';
import {
  ReportModal,
  TrustProfileCard,
  VerificationBadges,
  VerificationCenter,
} from '../components/TrustSafetyComponents';
import { RESOURCE_CATEGORIES } from '../shared/types';
import type {
  ResourceCategory,
  ResourceListing,
  RestrictionLevel,
  Review,
  TrustSummary,
} from '../shared/types';

function initialsForName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ProfilePage: React.FC = () => {
  const { viewParam, user, demoModeActive, supabaseConnected, navigate, pushToast, refreshAll } = useApp();
  const targetId = viewParam || user?.id;

  const [profile, setProfile] = useState<{
    id: string;
    username: string;
    displayName: string;
    bio: string;
    avatarUrl: string | null;
    cityArea: string;
    preferredCategories: ResourceCategory[];
    emailVerified: boolean;
    phoneVerified: boolean;
    phoneLast4: string | null;
    identityVerified: boolean;
    restrictionLevel?: RestrictionLevel;
    isDemo: boolean;
    createdAt: string;
  } | null>(null);
  const [trustSummary, setTrustSummary] = useState<TrustSummary | null>(null);
  const [listings, setListings] = useState<ResourceListing[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportUserOpen, setReportUserOpen] = useState(false);

  const loadProfile = () => {
    if (!targetId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    if (supabaseConnected) {
      profilesService
        .getProfileBundle(targetId)
        .then((res) => {
          if (res.ok && res.data) {
            setProfile(res.data.profile);
            setTrustSummary(res.data.trustSummary);
            setListings(res.data.listings);
            setReviews(res.data.reviews);
          } else {
            setProfile(null);
          }
        })
        .finally(() => setLoading(false));
      return;
    }

    apiFetch<{
      profile: NonNullable<typeof profile>;
      trustSummary: TrustSummary | null;
      listings: ResourceListing[];
      reviews: Review[];
    }>(`/api/profiles/${targetId}`)
      .then((res) => {
        setProfile(res.profile);
        setTrustSummary(res.trustSummary);
        setListings(res.listings);
        setReviews(res.reviews);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadProfile();
  }, [targetId, supabaseConnected, user?.emailVerified, user?.phoneVerified]);

  const handleBlockUser = async () => {
    if (!profile || !user) {
      navigate('login');
      return;
    }
    try {
      if (supabaseConnected) {
        const res = await safetyService.blockUser(user.id, profile.id);
        if (!res.ok) throw new Error(res.error || 'Unable to block user.');
        await refreshAll();
      } else {
        await apiFetch('/api/blocks', {
          method: 'POST',
          body: JSON.stringify({ userId: profile.id }),
        });
      }
      pushToast('info', `Blocked ${profile.displayName}. Their listings are now hidden.`);
      navigate('explore');
    } catch {
      pushToast('error', 'Unable to block user.');
    }
  };

  const content = loading ? (
    <div className="h-48 rounded-xl bg-slate-200 dark:bg-white/5 animate-pulse" />
  ) : !profile ? (
    <p className="text-sm text-slate-500">Member profile not found.</p>
  ) : (
    <div className="space-y-8">
      <div className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col sm:flex-row justify-between gap-4">
        <div className="flex items-start gap-4">
          {profile.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt={`${profile.displayName} avatar`}
              className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-white/15 shrink-0"
            />
          ) : (
            <div
              className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-600/25 to-cyan-500/25 border border-violet-500/30 flex items-center justify-center font-display text-lg font-bold text-slate-900 dark:text-white shrink-0"
              aria-hidden="true"
            >
              {initialsForName(profile.displayName)}
            </div>
          )}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {profile.displayName}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                @{profile.username} · {profile.cityArea}
              </span>
              {profile.isDemo && (
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                  DEMO PROFILE
                </span>
              )}
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
              {profile.bio || 'No bio added yet.'}
            </p>
            <div className="pt-1">
              <VerificationBadges
                emailVerified={profile.emailVerified}
                phoneVerified={profile.phoneVerified}
                identityVerified={profile.identityVerified}
                isDemo={profile.isDemo}
              />
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 shrink-0">
          {user?.id === profile.id ? (
            <button
              type="button"
              onClick={() => navigate('edit-profile')}
              className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500"
            >
              Edit Profile
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => (user ? setReportUserOpen(true) : navigate('login'))}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs hover:text-rose-500"
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                Report Member
              </button>
              <button
                type="button"
                onClick={handleBlockUser}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-rose-500/40 text-rose-500 text-xs hover:bg-rose-500/10"
              >
                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                Block
              </button>
            </>
          )}
        </div>
      </div>

      {trustSummary && (
        <TrustProfileCard
          trust={trustSummary}
          restrictionLevel={profile.restrictionLevel}
        />
      )}

      {user && user.id === profile.id && (
        <VerificationCenter
          user={user}
          demoModeActive={demoModeActive}
          onVerified={async () => {
            await refreshAll();
            loadProfile();
          }}
          pushToast={pushToast}
        />
      )}

      <ReportModal
        open={reportUserOpen}
        onClose={() => setReportUserOpen(false)}
        targetType="user"
        targetId={profile.id}
        targetLabel={`${profile.displayName} (@${profile.username})`}
        defaultCategory="unsafe_behavior"
        pushToast={pushToast}
      />

      <div className="space-y-4">
        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Shared Listings ({listings.length})
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {listings.map((item) => (
            <ResourceCard key={item.id} resource={item} />
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Verified Reviews Received ({reviews.length})
        </h3>
        {reviews.length === 0 ? (
          <p className="text-xs text-slate-500">No reviews yet.</p>
        ) : (
          <div className="space-y-3">
            {reviews.map((r) => (
              <div key={r.id} className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-sm space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    {r.reviewerName} · {r.rating}/5 · {r.resourceTitle}
                  </span>
                  <span className="font-mono text-[11px]">{r.createdAt.slice(0, 10)}</span>
                </div>
                <p className="text-slate-700 dark:text-slate-300">{r.comment}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  if (user) {
    return <WorkspaceLayout title="Member Profile">{content}</WorkspaceLayout>;
  }
  return <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">{content}</div>;
};

export const EditProfilePage: React.FC = () => {
  const { user, supabaseConnected, refreshAll, navigate, pushToast } = useApp();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [cityArea, setCityArea] = useState(user?.cityArea || '');
  const [preferred, setPreferred] = useState<ResourceCategory[]>(user?.preferredCategories || []);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatarUrl || null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setUsername(user.username);
    setBio(user.bio);
    setCityArea(user.cityArea);
    setPreferred(user.preferredCategories);
    setAvatarUrl(user.avatarUrl);
  }, [user]);

  const toggleCat = (cat: ResourceCategory) => {
    setPreferred((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (supabaseConnected && user) {
          const up = await storageService.uploadImageDataUrl({
            userId: user.id,
            dataUrl: String(reader.result),
            bucket: 'resource-images',
          });
          if (!up.ok || !up.data) throw new Error(up.error || 'Upload failed.');
          setAvatarUrl(up.data.url);
        } else {
          const res = await apiFetch<{ url: string }>('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({ dataUrl: String(reader.result) }),
          });
          setAvatarUrl(res.url);
        }
        pushToast('success', 'Avatar uploaded.');
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Upload failed.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (displayName.trim().length < 2) {
      pushToast('error', 'Display name must be at least 2 characters.');
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(username.trim())) {
      pushToast('error', 'Username must be 3–30 letters, numbers, or underscores.');
      return;
    }
    if (cityArea.trim().length < 2) {
      pushToast('error', 'Please enter a general city or campus area.');
      return;
    }

    setSaving(true);
    try {
      if (supabaseConnected && user) {
        const res = await profilesService.updateOwnProfile(user.id, {
          displayName: displayName.trim(),
          username: username.trim(),
          bio: bio.trim(),
          cityArea: cityArea.trim(),
          preferredCategories: preferred,
          avatarUrl,
        });
        if (!res.ok) throw new Error(res.error || 'Update failed.');
      } else {
        await apiFetch('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify({
            displayName: displayName.trim(),
            username: username.trim(),
            bio: bio.trim(),
            cityArea: cityArea.trim(),
            preferredCategories: preferred,
            avatarUrl,
          }),
        });
      }
      await refreshAll();
      pushToast('success', 'Profile saved.');
      navigate('profile', user?.id || null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <WorkspaceLayout title="Edit Profile">
      <form
        onSubmit={handleSubmit}
        className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-medium mb-1">
              Display Name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="prof-user" className="block text-xs font-medium mb-1">
              Username
            </label>
            <input
              id="prof-user"
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="prof-area" className="block text-xs font-medium mb-1">
            City or General Area
          </label>
          <input
            id="prof-area"
            type="text"
            required
            value={cityArea}
            onChange={(e) => setCityArea(e.target.value)}
            className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
          />
        </div>

        <div>
          <label htmlFor="prof-bio" className="block text-xs font-medium mb-1">
            Bio
          </label>
          <textarea
            id="prof-bio"
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-2">Profile Picture</label>
          <div className="flex flex-wrap items-center gap-4">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt="Profile avatar preview"
                className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-white/15"
              />
            ) : (
              <div
                className="w-14 h-14 rounded-xl bg-gradient-to-br from-violet-600/25 to-cyan-500/25 border border-violet-500/30 flex items-center justify-center font-display text-base font-bold text-slate-900 dark:text-white"
                aria-hidden="true"
              >
                {initialsForName(displayName || 'SS')}
              </div>
            )}
            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload Photo
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarUpload} className="hidden" />
            </label>
            {avatarUrl && (
              <button
                type="button"
                onClick={() => setAvatarUrl(null)}
                className="text-xs text-rose-500 hover:underline"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        <div>
          <p className="text-xs font-medium mb-2">Preferred Categories</p>
          <div className="flex flex-wrap gap-2">
            {RESOURCE_CATEGORIES.map((cat) => {
              const selected = preferred.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleCat(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    selected
                      ? 'bg-violet-600 border-violet-600 text-white'
                      : 'border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500"
        >
          {saving ? 'Saving...' : 'Save Profile'}
        </button>
      </form>
    </WorkspaceLayout>
  );
};

export const SettingsPage: React.FC = () => {
  const {
    user,
    settings,
    demoModeActive,
    supabaseConnected,
    supabaseSchemaPending,
    supabaseKeySource,
    supabaseStatusError,
    refreshAll,
    pushToast,
    theme,
    toggleTheme,
    navigate,
  } = useApp();
  const clientCfg = getSupabaseClientConfig();
  const [blockedUsers, setBlockedUsers] = useState<
    { id: string; displayName: string; username: string }[]
  >([]);

  const loadBlocks = () => {
    if (!user) return;
    if (supabaseConnected) {
      safetyService
        .listBlockedUsers(user.id)
        .then((res) => setBlockedUsers(res.ok && res.data ? res.data : []))
        .catch(() => setBlockedUsers([]));
      return;
    }
    apiFetch<{ blockedUsers: { id: string; displayName: string; username: string }[] }>(
      '/api/blocks'
    )
      .then((res) => setBlockedUsers(res.blockedUsers))
      .catch(() => setBlockedUsers([]));
  };

  useEffect(() => {
    if (user) loadBlocks();
  }, [user, supabaseConnected]);

  const unblock = async (id: string) => {
    try {
      if (supabaseConnected && user) {
        const res = await safetyService.unblockUser(user.id, id);
        if (!res.ok) throw new Error(res.error || 'Could not unblock user.');
      } else {
        await apiFetch(`/api/blocks/${id}`, { method: 'DELETE' });
      }
      loadBlocks();
      await refreshAll();
      pushToast('info', 'User unblocked.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not unblock user.');
    }
  };

  return (
    <WorkspaceLayout
      title="Account & Privacy Settings"
      action={
        <button
          type="button"
          onClick={() => navigate('safety')}
          className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/10"
        >
          Trust &amp; Safety Center
        </button>
      }
    >
      <div className="space-y-6">
        {user && (
          <VerificationCenter
            user={user}
            demoModeActive={demoModeActive}
            onVerified={refreshAll}
            pushToast={pushToast}
          />
        )}

        {/* Appearance */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Theme Preference
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current theme: {theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
            </p>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold"
          >
            Switch to {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>

        {/* Blocked Users */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Blocked Accounts ({blockedUsers.length})
          </h2>
          {blockedUsers.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No blocked accounts.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-white/10">
              {blockedUsers.map((b) => (
                <li key={b.id} className="py-2 flex items-center justify-between text-xs">
                  <span>
                    {b.displayName} (@{b.username})
                  </span>
                  <button
                    type="button"
                    onClick={() => unblock(b.id)}
                    className="text-cyan-600 dark:text-cyan-400 font-semibold hover:underline"
                  >
                    Unblock
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Future Revenue Architecture (Informational Non-Transactional Preview) */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-500" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Pricing &amp; Future Revenue Architecture (Non-Transactional)
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            No live payment processing or financial collection is enabled. Current platform reference configuration:
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums pt-2">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/5">
              <p className="text-slate-500">Booking Commission</p>
              <p className="font-mono font-semibold mt-0.5">{settings?.commissionPercent ?? 5}% (Future)</p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/5">
              <p className="text-slate-500">Featured Listing</p>
              <p className="font-mono font-semibold mt-0.5">${settings?.featuredListingFee ?? 4} (Future)</p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/5">
              <p className="text-slate-500">Business Plan</p>
              <p className="font-mono font-semibold mt-0.5">${settings?.businessPlanMonthly ?? 29}/mo (Future)</p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/5">
              <p className="text-slate-500">Campus License</p>
              <p className="font-mono font-semibold mt-0.5">${settings?.institutionalAnnual ?? 490}/yr (Future)</p>
            </div>
          </div>
        </div>
        {/* Environment & Demo Mode Status */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-2.5">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-500" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Environment &amp; Storage Mode
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {supabaseConnected
              ? 'Live Supabase backend is connected and schema-verified (Supabase Auth, PostgreSQL with Row Level Security, and Supabase Storage).'
              : supabaseSchemaPending
                ? 'Public Supabase URL and key are detected, but database tables are not ready yet. Run SQL migrations 001 through 005 in your Supabase SQL Editor and refresh. Demo Mode (local SQLite) is active as automatic fallback.'
                : 'Demo Mode is active using local persistent SQLite storage (.data/sharespace.db) and local session auth. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) after running SQL migrations 001–005 to connect Live Supabase.'}
          </p>
          {clientCfg.strippedExtraPath && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5">
              Tip: Your <code className="font-mono">VITE_SUPABASE_URL</code> included an extra path (such as <code className="font-mono">/rest/v1</code>). SHARESPACE automatically normalized it to <code className="font-mono">{clientCfg.url}</code> so requests work properly. For cleanest config, set <code className="font-mono">VITE_SUPABASE_URL</code> to the root Project URL only.
            </p>
          )}
          {supabaseSchemaPending && supabaseStatusError && (
            <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
              Schema check detail: {supabaseStatusError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/5">
              <p className="text-slate-500">Application &amp; Auth Mode</p>
              <p className="font-mono font-semibold mt-0.5 text-cyan-600 dark:text-cyan-400">
                {supabaseConnected
                  ? 'Live Supabase (Auth + RLS Postgres)'
                  : demoModeActive
                    ? 'Demo Fallback (SQLite + Local Session)'
                    : 'Production Mode (Supabase)'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/5">
              <p className="text-slate-500">Public Supabase Client Env</p>
              <p className="font-mono font-semibold mt-0.5">
                {supabaseConnected
                  ? `Connected & Verified (${supabaseKeySource} key)`
                  : supabaseSchemaPending
                    ? `Keys Detected (${supabaseKeySource}) · Run Migrations 001–005`
                    : clientCfg.configured
                      ? `Keys Detected (${clientCfg.keySource})`
                      : 'Not configured (using demo backend)'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </WorkspaceLayout>
  );
};
