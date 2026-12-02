import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Flag,
  HelpCircle,
  Lock,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { safetyService, storageService } from '../lib/supabaseServices';
import { REPORT_CATEGORY_OPTIONS } from '../shared/bookingRules';
import { RESOURCE_CATEGORIES } from '../shared/types';
import type { ReportCategory } from '../shared/types';

export const CategoriesPage: React.FC = () => {
  const { resources, setExploreCategoryFilter, navigate } = useApp();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
          All 14 Resource Categories
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Select any category to browse available items or post a community request.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {RESOURCE_CATEGORIES.map((category, idx) => {
          const count = resources.filter((r) => r.category === category).length;
          return (
            <button
              key={category}
              type="button"
              onClick={() => {
                setExploreCategoryFilter(category);
                navigate('explore');
              }}
              className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-left hover:border-violet-500/50 dark:hover:border-cyan-400/50 transition-colors flex items-center justify-between gap-4"
            >
              <div>
                <p className="font-mono text-xs text-violet-600 dark:text-cyan-400">
                  {String(idx + 1).padStart(2, '0')}
                </p>
                <h2 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {category}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {count} active listing{count === 1 ? '' : 's'}
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const HowItWorksPage: React.FC = () => {
  const { navigate } = useApp();
  const steps = [
    {
      num: '01',
      title: 'List or Discover Safely',
      body: 'Owners list unused cameras, tools, study guides, or gear with clear dates, rules, and general neighborhood/campus area—never exposing exact home addresses.',
    },
    {
      num: '02',
      title: 'Smart Matching & Demand Radar',
      body: 'Borrowers can search listings directly or post a Request. Our transparent matching scorer surfaces compatible listings and alerts matching owners.',
    },
    {
      num: '03',
      title: 'Approve & Prevent Conflicts',
      body: 'Owners review each booking request and accept or decline. Confirmed dates lock automatically to prevent double-booking.',
    },
    {
      num: '04',
      title: 'Two-Party Handover & Return',
      body: 'Meet in public community spaces. Both borrower and owner confirm handover to mark the booking Active, then confirm return to complete it.',
    },
    {
      num: '05',
      title: 'Verified Reviews Only',
      body: 'Reviews are strictly locked to completed bookings, eliminating fake ratings and building explainable member reliability.',
    },
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="space-y-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">
          How SHARESPACE Works
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300">
          Designed around real-world accountability from first request to safe return.
        </p>
      </div>

      <div className="space-y-4">
        {steps.map((s) => (
          <div
            key={s.num}
            className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col sm:flex-row gap-4"
          >
            <span className="font-mono text-sm font-bold text-violet-600 dark:text-cyan-400 shrink-0">
              {s.num}.
            </span>
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {s.title}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {s.body}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => navigate('explore')}
          className="px-5 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-semibold"
        >
          Explore Resources
        </button>
        <button
          type="button"
          onClick={() => navigate('safety')}
          className="px-5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 text-sm font-semibold"
        >
          Read Safety Guide
        </button>
      </div>
    </div>
  );
};

export const AboutPage: React.FC = () => (
  <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8">
    <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">
      About SHARESPACE
    </h1>
    <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
      SHARESPACE started from a straightforward observation on campuses and in dense neighborhoods: dozens of people within walking distance own specialized equipment—calculators, DSLR lenses, drills, audio gear, projectors—while others buy brand-new duplicates for a single weekend project.
    </p>
    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
      {[
        {
          icon: Users,
          title: 'Local First',
          text: 'Built for students, clubs, makerspaces, and local neighborhoods before expanding to broader city networks.',
        },
        {
          icon: Shield,
          title: 'Honest Trust Signals',
          text: 'We never inflate trust scores or fake verification badges. Reliability reflects completed transactions and verified reviews.',
        },
        {
          icon: Lock,
          title: 'Privacy Preserving',
          text: 'Manual general-area selection keeps personal home addresses private; Demand Radar aggregates trends anonymously.',
        },
      ].map((c) => {
        const Icon = c.icon;
        return (
          <div key={c.title} className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-2">
            <Icon className="w-5 h-5 text-violet-600 dark:text-cyan-400" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">{c.title}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{c.text}</p>
          </div>
        );
      })}
    </div>
  </div>
);

export const FaqPage: React.FC = () => {
  const faqs = [
    {
      q: 'Does SHARESPACE process real payments right now?',
      a: 'No. Currently SHARESPACE operates without live financial processing. Members can share items for free or display reference daily rates and deposits while agreeing directly on handover terms.',
    },
    {
      q: 'Is my home address visible to strangers?',
      a: 'No. Listings and requests only display a general area (such as "North Campus" or "Downtown Arts District"). Specific public meetup points are coordinated in private messages after booking approval.',
    },
    {
      q: 'How does Smart Matching work?',
      a: 'Smart Matching uses a deterministic, transparent scoring rubric across category, keyword overlap, general area, date availability, budget, and condition—not opaque black-box guesswork.',
    },
    {
      q: 'Who can leave a review?',
      a: 'Only the borrower on a Booking that has reached Completed status (both handover and return confirmed) can submit one review per transaction. Self-reviews and duplicate reviews are blocked on the server.',
    },
    {
      q: 'What items are prohibited?',
      a: 'Weapons, firearms, explosives, illegal substances, prescription medications, hazardous chemicals, stolen goods, and counterfeit products are strictly prohibited and automatically blocked.',
    },
  ];
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
        Frequently Asked Questions
      </h1>
      <div className="space-y-4">
        {faqs.map((item) => (
          <div key={item.q} className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">{item.q}</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.a}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

export const SafetyPage: React.FC = () => {
  const { user, resources, supabaseConnected, navigate, pushToast, refreshAll } = useApp();

  const [reportTargetType, setReportTargetType] = useState<'listing' | 'user'>('listing');
  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [reportCategory, setReportCategory] = useState<ReportCategory>('suspicious_listing');
  const [reportReason, setReportReason] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [evidenceUrls, setEvidenceUrls] = useState<string[]>([]);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);

  const [blockedUsers, setBlockedUsers] = useState<
    { id: string; displayName: string; username: string; createdAt: string }[]
  >([]);
  const [blockTargetId, setBlockTargetId] = useState('');
  const [blockLoading, setBlockLoading] = useState(false);

  const uniqueMembers = useMemo(() => {
    const map = new Map<string, { id: string; name: string; username: string }>();
    for (const r of resources) {
      if (r.ownerId && r.ownerId !== user?.id && !map.has(r.ownerId)) {
        map.set(r.ownerId, {
          id: r.ownerId,
          name: r.ownerName || 'Community Member',
          username: r.ownerUsername || 'member',
        });
      }
    }
    return Array.from(map.values());
  }, [resources, user?.id]);

  useEffect(() => {
    if (reportTargetType === 'listing') {
      setSelectedTargetId(resources[0]?.id || '');
    } else {
      setSelectedTargetId(uniqueMembers[0]?.id || '');
    }
  }, [reportTargetType, resources, uniqueMembers]);

  useEffect(() => {
    if (!blockTargetId && uniqueMembers.length > 0) {
      setBlockTargetId(uniqueMembers[0].id);
    }
  }, [uniqueMembers, blockTargetId]);

  const loadBlocks = async () => {
    if (!user) return;
    try {
      if (supabaseConnected) {
        const res = await safetyService.listBlockedUsers(user.id);
        setBlockedUsers(res.ok && res.data ? res.data : []);
      } else {
        const res = await apiFetch<{
          blockedUsers: { id: string; displayName: string; username: string; createdAt: string }[];
        }>('/api/blocks');
        setBlockedUsers(res.blockedUsers);
      }
    } catch {
      // Ignore quietly
    }
  };

  useEffect(() => {
    loadBlocks();
  }, [user, supabaseConnected]);

  const handleEvidenceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingEvidence(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        let uploadedUrl: string;
        if (supabaseConnected && user) {
          const up = await storageService.uploadImageDataUrl({
            userId: user.id,
            dataUrl: String(reader.result),
            bucket: 'safety-evidence',
          });
          if (!up.ok || !up.data) throw new Error(up.error || 'Upload failed.');
          uploadedUrl = up.data.url;
        } else {
          const res = await apiFetch<{ url: string }>('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({ dataUrl: String(reader.result) }),
          });
          uploadedUrl = res.url;
        }
        setEvidenceUrls((prev) => [...prev.slice(0, 3), uploadedUrl]);
        pushToast('success', 'Evidence screenshot attached.');
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Upload failed.');
      } finally {
        setUploadingEvidence(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSafetyReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      pushToast('info', 'Please sign in to submit a safety report.');
      navigate('login');
      return;
    }
    if (!selectedTargetId) {
      pushToast('error', 'Please select a listing or member to report.');
      return;
    }
    if (reportDetails.trim().length < 5) {
      pushToast('error', 'Please provide at least 5 characters describing the concern.');
      return;
    }
    const defaultLabel =
      REPORT_CATEGORY_OPTIONS.find((o) => o.value === reportCategory)?.label || 'Safety report';
    setSubmittingReport(true);
    try {
      if (supabaseConnected) {
        const res = await safetyService.fileReport({
          reporterId: user.id,
          targetType: reportTargetType,
          targetId: selectedTargetId,
          category: reportCategory,
          reason: reportReason.trim() || defaultLabel,
          details: reportDetails.trim(),
          evidenceUrls,
        });
        if (!res.ok) throw new Error(res.error || 'Could not submit report.');
      } else {
        await apiFetch('/api/reports', {
          method: 'POST',
          body: JSON.stringify({
            targetType: reportTargetType,
            targetId: selectedTargetId,
            category: reportCategory,
            reason: reportReason.trim() || defaultLabel,
            details: reportDetails.trim(),
            evidenceUrls,
          }),
        });
      }
      setReportReason('');
      setReportDetails('');
      setEvidenceUrls([]);
      pushToast('success', 'Safety report logged to the Admin Moderation queue.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleBlockMember = async () => {
    if (!user) {
      navigate('login');
      return;
    }
    if (!blockTargetId) return;
    setBlockLoading(true);
    try {
      if (supabaseConnected) {
        const res = await safetyService.blockUser(user.id, blockTargetId);
        if (!res.ok) throw new Error(res.error || 'Could not block user.');
      } else {
        await apiFetch('/api/blocks', {
          method: 'POST',
          body: JSON.stringify({ userId: blockTargetId }),
        });
      }
      await loadBlocks();
      await refreshAll();
      pushToast('success', 'Member blocked. Their listings and chats are hidden.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not block user.');
    } finally {
      setBlockLoading(false);
    }
  };

  const handleUnblockMember = async (id: string) => {
    try {
      if (supabaseConnected) {
        const res = await safetyService.unblockUser(user!.id, id);
        if (!res.ok) throw new Error(res.error || 'Could not unblock user.');
      } else {
        await apiFetch(`/api/blocks/${id}`, { method: 'DELETE' });
      }
      await loadBlocks();
      await refreshAll();
      pushToast('success', 'Member unblocked.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not unblock user.');
    }
  };

  const safetyFaqs = [
    {
      q: 'Does SHARESPACE guarantee physical safety or verify government IDs right now?',
      a: 'No. No marketplace can guarantee physical safety in person-to-person meetups. Identity/KYC badges are currently marked "Future Provider" and are never simulated or faked in Demo Mode. Email and Phone badges in Demo Mode are clearly labeled DEMO.',
    },
    {
      q: 'How are Trust & Reliability indicators calculated?',
      a: 'Profiles display real logged counts—Member Since date, Account Age, Completed Bookings, Verified Reviews, and Booking Cancellations. Any DEMO SCORE shown is transparently computed from those metrics and displays "No completed activity yet" if activity is zero.',
    },
    {
      q: 'How do I report a damaged return or handover issue?',
      a: 'Open your active booking in My Bookings, document observations in the Condition Checklist (with optional photos), and select Report Dispute so moderation receives the full timeline and attachments.',
    },
    {
      q: 'What happens when I block someone?',
      a: 'Blocked members cannot message you or send booking requests on your listings, and their listings are filtered out of your Explore feed.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      {/* Header & Honest Transparency Notice */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <ShieldCheck className="w-7 h-7 text-cyan-500" aria-hidden="true" />
              Trust &amp; Safety Center
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Practical guidelines, transparent verification standards, reporting tools, blocking controls, and dispute support.
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => navigate('bookings')}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Open Booking Disputes
            </button>
          )}
        </div>

        <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">Honest Transparency Statement</p>
            <p>
              SHARESPACE equips members with two-party confirmations, condition checklists, and moderation tools—but no online platform can guarantee personal safety or item condition during physical meetups. Demo verification tiers are labeled DEMO; external ID/KYC verification is reserved for a real future provider.
            </p>
          </div>
        </div>
      </div>

      {/* 4 Core Guidance Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-violet-500" aria-hidden="true" />
            Community Guidelines
          </h2>
          <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>• Only share items you legitimately own or are authorized to lend.</li>
            <li>• Disclose known wear, flaws, and required accessories honestly before booking approval.</li>
            <li>• Weapons, hazardous chemicals, pharmaceuticals, and stolen goods are strictly prohibited.</li>
            <li>• Respectful conduct is mandatory; harassment, intimidation, or fraud concerns face account restriction.</li>
          </ul>
        </section>

        <section className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-cyan-500" aria-hidden="true" />
            Handover &amp; Safe Sharing Tips
          </h2>
          <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>• Meet in staffed, well-lit public places (campus libraries, student unions, civic lobbies).</li>
            <li>• Test electronics/equipment together and fill out the Booking Condition Checklist before tapping Confirm Handover.</li>
            <li>• Snap optional handover and return condition photos inside Booking Details for mutual peace of mind.</li>
            <li>• Never confirm return receipt until all accessories and parts are inspected.</li>
          </ul>
        </section>

        <section className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-500" aria-hidden="true" />
            Privacy Guidance
          </h2>
          <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>• Listings only publish a general neighborhood or campus zone—never your home street address.</li>
            <li>• Keep scheduling and meetup notes inside SHARESPACE Messages so moderation has an audit trail if needed.</li>
            <li>• Avoid sharing bank credentials, government ID numbers, or unrelated personal contacts in chat.</li>
          </ul>
        </section>

        <section className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" aria-hidden="true" />
            Dispute Support
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            If an item is returned damaged, missing accessories, or a party misses a scheduled handover, use <strong className="text-slate-900 dark:text-white">Report Dispute</strong> directly on the Booking page so moderators receive the booking timeline and condition photos.
          </p>
          <button
            type="button"
            onClick={() => navigate(user ? 'bookings' : 'login')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-500"
          >
            {user ? 'Go to My Bookings for Dispute Support' : 'Sign In for Dispute Support'}
          </button>
        </section>
      </div>

      {/* Interactive Report & Block Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Report a User or Listing Form */}
        <form
          onSubmit={handleSafetyReportSubmit}
          className="lg:col-span-7 p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Flag className="w-4 h-4 text-rose-500" aria-hidden="true" />
              Report a User or Listing
            </h2>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs">
              {(['listing', 'user'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setReportTargetType(t)}
                  className={`px-3 py-1 rounded-md font-medium capitalize ${
                    reportTargetType === t
                      ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Report {t === 'listing' ? 'Listing' : 'User'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor="sc-target" className="block font-medium mb-1">
                Select {reportTargetType === 'listing' ? 'Listing' : 'Member'}
              </label>
              <select
                id="sc-target"
                value={selectedTargetId}
                onChange={(e) => setSelectedTargetId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
              >
                {reportTargetType === 'listing'
                  ? resources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} ({r.ownerName})
                      </option>
                    ))
                  : uniqueMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} (@{m.username})
                      </option>
                    ))}
              </select>
            </div>

            <div>
              <label htmlFor="sc-category" className="block font-medium mb-1">
                Safety Category
              </label>
              <select
                id="sc-category"
                value={reportCategory}
                onChange={(e) => setReportCategory(e.target.value as ReportCategory)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
              >
                {REPORT_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="text-xs">
            <label htmlFor="sc-reason" className="block font-medium mb-1">
              Summary Headline (optional)
            </label>
            <input
              id="sc-reason"
              type="text"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Brief headline for moderation review"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
            />
          </div>

          <div className="text-xs">
            <label htmlFor="sc-details" className="block font-medium mb-1">
              Description
            </label>
            <textarea
              id="sc-details"
              rows={3}
              required
              minLength={5}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Describe what happened, dates/messages involved, or policy concern..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {uploadingEvidence ? 'Uploading...' : 'Attach Evidence Photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploadingEvidence}
                onChange={handleEvidenceUpload}
                className="hidden"
              />
            </label>
            <button
              type="submit"
              disabled={submittingReport || uploadingEvidence}
              className="px-4 py-2 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-500 disabled:opacity-50"
            >
              {submittingReport ? 'Submitting...' : 'Submit Safety Report'}
            </button>
          </div>

          {evidenceUrls.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {evidenceUrls.map((url, idx) => (
                <div key={`${url}-${idx}`} className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-white/15">
                  <img src={url} alt={`Evidence ${idx + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove evidence ${idx + 1}`}
                    onClick={() => setEvidenceUrls((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-0.5 right-0.5 p-0.5 bg-black/70 text-white rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>

        {/* Block User Controls */}
        <div className="lg:col-span-5 p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Ban className="w-4 h-4 text-amber-500" aria-hidden="true" />
            Block User Controls
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Blocking hides a member&apos;s listings from your Explore view and stops new messages or booking requests between you.
          </p>

          {!user ? (
            <button
              type="button"
              onClick={() => navigate('login')}
              className="w-full py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold"
            >
              Sign In to Manage Blocked Users
            </button>
          ) : (
            <>
              <div className="flex gap-2 text-xs">
                <select
                  value={blockTargetId}
                  onChange={(e) => setBlockTargetId(e.target.value)}
                  aria-label="Select member to block"
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14]"
                >
                  {uniqueMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (@{m.username})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={blockLoading || !blockTargetId}
                  onClick={handleBlockMember}
                  className="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  Block
                </button>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/10">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Currently Blocked ({blockedUsers.length})
                </p>
                {blockedUsers.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No members currently blocked.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {blockedUsers.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-white/[0.03] text-xs"
                      >
                        <span>
                          {b.displayName}{' '}
                          <span className="text-slate-500">@{b.username}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUnblockMember(b.id)}
                          className="text-cyan-600 dark:text-cyan-400 font-semibold hover:underline"
                        >
                          Unblock
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Frequently Asked Safety Questions */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-cyan-500" aria-hidden="true" />
          Frequently Asked Safety Questions
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {safetyFaqs.map((item) => (
            <div
              key={item.q}
              className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-2"
            >
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                {item.q}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

export const GuidelinesPage: React.FC = () => (
  <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-6">
    <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
      Community Guidelines
    </h1>
    <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
      <p>1. Only list items you own or have explicit permission to lend.</p>
      <p>2. Describe item condition, flaws, and accessories honestly.</p>
      <p>3. Honor confirmed pickup and return windows; message promptly if plans change.</p>
      <p>4. Prohibited items (weapons, explosives, hazardous materials, prescription drugs, stolen property) result in immediate listing removal and account suspension.</p>
      <p>5. Treat every community member respectfully; harassment or discriminatory behavior is not tolerated.</p>
    </div>
  </div>
);

export const PrivacyPage: React.FC = () => (
  <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-4">
    <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
      Privacy Policy Template
    </h1>
    <p className="text-xs text-slate-500 dark:text-slate-400">
      Starter legal template — customize with qualified legal counsel prior to commercial launch.
    </p>
    <div className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
      <p>We collect account profile details (display name, username, email, general area), listing records, booking timelines, and messages strictly to operate the resource-sharing marketplace.</p>
      <p>When you join Early Access, we collect your email address, city or campus area, intended use (borrow, lend, both or institution), and a consent timestamp. These details are used to understand launch interest and manage SHARESPACE launch communications. The list is visible only to authorised administrators. Do not enter an exact home address or sensitive personal information.</p>
      <p>Passwords are salted and hashed with cryptographic scrypt and never stored in plaintext. Exact GPS coordinates are not required or stored.</p>
      <p>Demand Radar displays only aggregated, anonymized category and keyword counts.</p>
    </div>
  </div>
);

export const TermsPage: React.FC = () => (
  <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-4">
    <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
      Terms of Service Template
    </h1>
    <p className="text-xs text-slate-500 dark:text-slate-400">
      Starter legal template — customize with qualified legal counsel prior to commercial launch.
    </p>
    <div className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
      <p>SHARESPACE provides a coordination platform between resource owners and borrowers. Owners retain responsibility for listing accuracy and compliance with safety rules.</p>
      <p>No live payment processing or escrow is active in the current build. Any reference fees or deposits shown are informational only.</p>
      <p>Administrators reserve the right to pause listings, resolve disputes, and suspend accounts that violate community guidelines.</p>
    </div>
  </div>
);
