import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Calendar,
  CheckCircle2,
  Clock,
  Flag,
  HelpCircle,
  Lock,
  Mail,
  Phone,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Star,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { supabaseAuth } from '../lib/supabase';
import { safetyService, storageService } from '../lib/supabaseServices';
import { REPORT_CATEGORY_OPTIONS } from '../shared/bookingRules';
import type {
  ReportCategory,
  RestrictionLevel,
  TrustSummary,
  UserProfile,
} from '../shared/types';

export const VerificationBadges: React.FC<{
  emailVerified: boolean;
  phoneVerified: boolean;
  identityVerified: boolean;
  isDemo?: boolean;
  compact?: boolean;
}> = ({ emailVerified, phoneVerified, identityVerified, isDemo = false, compact = false }) => {
  const demoTag = isDemo ? ' (Demo)' : '';
  const hasAny = emailVerified || phoneVerified || identityVerified;

  if (!hasAny) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-300 dark:border-white/15 text-[11px] font-medium text-slate-500 dark:text-slate-400">
        <Clock className="w-3 h-3" aria-hidden="true" />
        Unverified Account
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {emailVerified && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300">
          <Mail className="w-3 h-3" aria-hidden="true" />
          Email Verified{demoTag}
        </span>
      )}
      {phoneVerified && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/10 border border-violet-500/30 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
          <Phone className="w-3 h-3" aria-hidden="true" />
          Phone Verified{demoTag}
        </span>
      )}
      {identityVerified && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <BadgeCheck className="w-3 h-3" aria-hidden="true" />
          ID Provider Verified
        </span>
      )}
      {!compact && !identityVerified && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400">
          <Lock className="w-3 h-3" aria-hidden="true" />
          ID Check: Future Integration
        </span>
      )}
    </div>
  );
};

export const VerificationCenter: React.FC<{
  user: UserProfile;
  demoModeActive: boolean;
  onVerified: () => Promise<void>;
  pushToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}> = ({ user, demoModeActive, onVerified, pushToast }) => {
  const { supabaseConnected } = useApp();
  const isLiveAccount = supabaseConnected && !user.isDemo && !demoModeActive;

  const [emailToken, setEmailToken] = useState('');
  const [generatedEmailToken, setGeneratedEmailToken] = useState<string | null>(null);
  const [emailLoading, setEmailLoading] = useState(false);

  const [phoneInput, setPhoneInput] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [generatedPhoneCode, setGeneratedPhoneCode] = useState<string | null>(null);
  const [phoneLoading, setPhoneLoading] = useState(false);

  const requestEmailToken = async () => {
    setEmailLoading(true);
    try {
      if (isLiveAccount) {
        const res = await supabaseAuth.resendConfirmation(user.email);
        if (!res.ok) throw new Error(res.error || 'Unable to resend confirmation email.');
        pushToast('success', 'Confirmation email sent. Check your inbox and click the link.');
      } else {
        const res = await apiFetch<{ demoVerificationToken?: string }>('/api/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({}),
        });
        setGeneratedEmailToken(res.demoVerificationToken || null);
        pushToast('info', 'Demo email verification token generated.');
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to send confirmation.');
    } finally {
      setEmailLoading(false);
    }
  };

  const confirmEmailToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailToken.trim()) {
      pushToast('error', 'Please paste the verification token.');
      return;
    }
    setEmailLoading(true);
    try {
      await apiFetch('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: emailToken.trim() }),
      });
      setEmailToken('');
      setGeneratedEmailToken(null);
      await onVerified();
      pushToast('success', 'Email verification completed.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Invalid verification token.');
    } finally {
      setEmailLoading(false);
    }
  };

  const requestPhoneCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = phoneInput.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      pushToast('error', 'Enter a valid 7–15 digit phone number.');
      return;
    }
    setPhoneLoading(true);
    try {
      const res = await apiFetch<{ demoPhoneCode?: string; phoneLast4?: string }>(
        '/api/auth/verify-phone',
        {
          method: 'POST',
          body: JSON.stringify({ phone: digits }),
        }
      );
      setGeneratedPhoneCode(res.demoPhoneCode || null);
      pushToast('info', 'Demo SMS verification code generated.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not send demo code.');
    } finally {
      setPhoneLoading(false);
    }
  };

  const confirmPhoneCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneCode.trim()) {
      pushToast('error', 'Enter the 6-digit phone verification code.');
      return;
    }
    setPhoneLoading(true);
    try {
      await apiFetch('/api/auth/verify-phone', {
        method: 'POST',
        body: JSON.stringify({ code: phoneCode.trim() }),
      });
      setPhoneCode('');
      setPhoneInput('');
      setGeneratedPhoneCode(null);
      await onVerified();
      pushToast('success', 'Demo phone verification completed.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Invalid phone code.');
    } finally {
      setPhoneLoading(false);
    }
  };

  return (
    <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-cyan-500" aria-hidden="true" />
            Verification Center
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {demoModeActive || user.isDemo
              ? 'Demo verification flows are clearly labeled DEMO. Badges only display after completion.'
              : 'Manage your account verification tiers.'}
          </p>
        </div>
        <VerificationBadges
          emailVerified={user.emailVerified}
          phoneVerified={user.phoneVerified}
          identityVerified={user.identityVerified}
          isDemo={user.isDemo || demoModeActive}
          compact
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Tier 1: Email Verification */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
              1. Email Verified
            </span>
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                user.emailVerified
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              {user.emailVerified
                ? user.isDemo || demoModeActive
                  ? 'DEMO VERIFIED'
                  : 'VERIFIED'
                : 'UNVERIFIED'}
            </span>
          </div>

          {user.emailVerified ? (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Email confirmed for <span className="font-mono">{user.email}</span>
              {(user.isDemo || demoModeActive) && ' (Demo Mode confirmation)'}.
            </p>
          ) : isLiveAccount ? (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Click the confirmation link sent to <span className="font-mono">{user.email}</span> to verify your account.
              </p>
              <button
                type="button"
                disabled={emailLoading}
                onClick={requestEmailToken}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-white dark:hover:bg-white/10"
              >
                {emailLoading ? 'Sending...' : 'Resend Confirmation Email'}
              </button>
              <button
                type="button"
                onClick={() => void onVerified()}
                className="w-full px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-semibold"
              >
                Refresh Status
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Generate a preview token to confirm your email in Demo Mode.
              </p>
              <button
                type="button"
                disabled={emailLoading}
                onClick={requestEmailToken}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-white dark:hover:bg-white/10"
              >
                Generate Demo Email Token
              </button>
              {generatedEmailToken && (
                <p className="text-[11px] font-mono text-cyan-600 dark:text-cyan-400 break-all">
                  Demo token: {generatedEmailToken}
                </p>
              )}
              <form onSubmit={confirmEmailToken} className="flex gap-1.5">
                <input
                  type="text"
                  value={emailToken}
                  onChange={(e) => setEmailToken(e.target.value)}
                  placeholder="Paste token..."
                  aria-label="Email verification token"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={emailLoading}
                  className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-semibold"
                >
                  Verify
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Tier 2: Phone Verification (Simulated SMS Demo Flow or Honest Live Provider Notice) */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-violet-500" aria-hidden="true" />
              2. Phone Verified
            </span>
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                user.phoneVerified
                  ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300'
                  : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-400'
              }`}
            >
              {user.phoneVerified
                ? isLiveAccount
                  ? 'SMS VERIFIED'
                  : 'DEMO VERIFIED'
                : isLiveAccount
                  ? 'SMS PROVIDER NEEDED'
                  : 'NOT VERIFIED'}
            </span>
          </div>

          {user.phoneVerified ? (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {isLiveAccount ? 'Phone check completed' : 'Demo SMS check completed'} for number ending in{' '}
              <span className="font-mono font-semibold">••••{user.phoneLast4 || '0000'}</span>.
            </p>
          ) : isLiveAccount ? (
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Live SMS verification requires connecting a third-party SMS provider in Supabase Phone Auth. Simulated demo codes are disabled for live accounts.
            </p>
          ) : (
            <div className="space-y-2.5">
              <form onSubmit={requestPhoneCode} className="space-y-2">
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="Demo phone (e.g. 2065550142)"
                  aria-label="Phone number for demo verification"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs"
                />
                <button
                  type="submit"
                  disabled={phoneLoading}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-white dark:hover:bg-white/10"
                >
                  Send Demo SMS Code
                </button>
              </form>
              {generatedPhoneCode && (
                <p className="text-[11px] font-mono text-cyan-600 dark:text-cyan-400">
                  Demo SMS code: {generatedPhoneCode}
                </p>
              )}
              <form onSubmit={confirmPhoneCode} className="flex gap-1.5">
                <input
                  type="text"
                  value={phoneCode}
                  onChange={(e) => setPhoneCode(e.target.value)}
                  placeholder="6-digit code"
                  aria-label="Phone verification code"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={phoneLoading}
                  className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-semibold"
                >
                  Confirm
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Tier 3: Identity Verification (Honest Future KYC Integration) */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              3. Identity Verification
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300">
              {user.identityVerified ? 'PROVIDER VERIFIED' : 'FUTURE PROVIDER'}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {user.identityVerified
              ? 'Verified by an authorized external identity provider.'
              : 'Not active in Demo Mode. Government or campus ID badges are never simulated and require an external KYC provider integration.'}
          </p>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Status: Awaiting third-party KYC integration
          </p>
        </div>
      </div>
    </div>
  );
};

export const TrustProfileCard: React.FC<{
  trust: TrustSummary;
  restrictionLevel?: RestrictionLevel;
}> = ({ trust, restrictionLevel = 'none' }) => {
  const [showFormula, setShowFormula] = useState(false);

  return (
    <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Shield className="w-4 h-4 text-cyan-500" aria-hidden="true" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Public Trust &amp; Reliability Profile
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/25 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300">
              {trust.tierLabel}
            </span>
            {restrictionLevel !== 'none' && (
              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-700 dark:text-amber-300 capitalize">
                Standing: {restrictionLevel}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">{trust.explanation}</p>
        </div>

        {/* Honest Demo Score Badge (Strictly computed from activity, null if none) */}
        <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] min-w-[170px] shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-violet-600 dark:text-cyan-400 font-semibold">
              DEMO SCORE
            </span>
            <button
              type="button"
              onClick={() => setShowFormula((v) => !v)}
              aria-label="Toggle Demo Score calculation formula"
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          {trust.demoScore !== null ? (
            <p className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white tabular-nums">
              {trust.demoScore}
              <span className="text-xs font-normal text-slate-500"> / 100</span>
            </p>
          ) : (
            <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              No completed activity yet
            </p>
          )}
        </div>
      </div>

      {showFormula && (
        <div className="p-3 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300">
          {trust.demoScoreFormula}
        </div>
      )}

      {/* Structured Trust Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
        <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5">
          <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
            Member Since
          </p>
          <p className="font-semibold text-slate-900 dark:text-white mt-1">{trust.memberSince}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Account age: {trust.accountAgeLabel}</p>
        </div>

        <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5">
          <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            Completed Bookings
          </p>
          <p className="font-semibold text-slate-900 dark:text-white mt-1">
            {trust.completedBookings}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {trust.onTimeConfirmationsCount} full handover/return logs
          </p>
        </div>

        <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5">
          <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Star className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            Verified Reviews
          </p>
          <p className="font-semibold text-slate-900 dark:text-white mt-1">
            {trust.verifiedReviewsCount > 0 && trust.averageRating !== null
              ? `${trust.averageRating.toFixed(1)} / 5 (${trust.verifiedReviewsCount})`
              : '0 reviews yet'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Strictly post-completion</p>
        </div>

        <div className="p-3 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5">
          <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            Cancellations
          </p>
          <p className="font-semibold text-slate-900 dark:text-white mt-1">
            {trust.cancellationsCount}{' '}
            {trust.cancellationRatePercent !== null ? `(${trust.cancellationRatePercent}%)` : ''}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {trust.resolvedReportsAgainst} upheld safety report
            {trust.resolvedReportsAgainst === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Verification Status Summary & Transparency Notice */}
      <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <VerificationBadges
          emailVerified={trust.emailVerified}
          phoneVerified={trust.phoneVerified}
          identityVerified={trust.identityVerified}
          isDemo={trust.isDemoProfile}
        />
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Trust indicators reflect logged booking activity only—never a guarantee of personal safety.
        </p>
      </div>
    </div>
  );
};

export const ReportModal: React.FC<{
  open: boolean;
  onClose: () => void;
  targetType: 'user' | 'listing' | 'review' | 'dispute';
  targetId: string;
  targetLabel: string;
  defaultCategory?: ReportCategory;
  onSubmitted?: () => void;
  pushToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}> = ({
  open,
  onClose,
  targetType,
  targetId,
  targetLabel,
  defaultCategory = 'suspicious_listing',
  onSubmitted,
  pushToast,
}) => {
  const { user, supabaseConnected } = useApp();
  const [category, setCategory] = useState<ReportCategory>(defaultCategory);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [evidenceUrls, setEvidenceUrls] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setCategory(defaultCategory);
    setReason('');
    setDetails('');
    setEvidenceUrls([]);
  }, [open, defaultCategory, targetId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleEvidenceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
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
        setUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedLabel =
      REPORT_CATEGORY_OPTIONS.find((o) => o.value === category)?.label || 'Safety report';
    const finalReason = reason.trim() || selectedLabel;
    if (details.trim().length < 5) {
      pushToast('error', 'Please provide at least 5 characters describing the issue.');
      return;
    }

    setSubmitting(true);
    try {
      if (supabaseConnected && user) {
        const res = await safetyService.fileReport({
          reporterId: user.id,
          targetType,
          targetId,
          category,
          reason: finalReason,
          details: details.trim(),
          evidenceUrls,
        });
        if (!res.ok) throw new Error(res.error || 'Could not submit report.');
      } else {
        await apiFetch('/api/reports', {
          method: 'POST',
          body: JSON.stringify({
            targetType,
            targetId,
            category,
            reason: finalReason,
            details: details.trim(),
            evidenceUrls,
          }),
        });
      }
      pushToast('success', 'Report submitted to the Admin Moderation queue.');
      onSubmitted?.();
      onClose();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="safety-report-modal-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D1424] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="safety-report-modal-title"
              className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <Flag className="w-4 h-4 text-rose-500" aria-hidden="true" />
              Report {targetType === 'user' ? 'Member' : targetType === 'listing' ? 'Listing' : targetType === 'review' ? 'Review' : 'Dispute'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-sm">
              Target: {targetLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div>
          <label htmlFor="rep-category" className="block text-xs font-medium mb-1">
            Safety Category
          </label>
          <select
            id="rep-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ReportCategory)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
          >
            {REPORT_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-reason" className="block text-xs font-medium mb-1">
            Short Summary (optional)
          </label>
          <input
            id="rep-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Brief headline (e.g. Unresponsive return or fake photos)"
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
          />
        </div>

        <div>
          <label htmlFor="rep-details" className="block text-xs font-medium mb-1">
            Detailed Description
          </label>
          <textarea
            id="rep-details"
            rows={3}
            required
            minLength={5}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Describe what happened so moderators can review accurately..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Evidence Attachment (Optional Photo / Screenshot)
            </span>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {uploading ? 'Uploading...' : 'Attach Image'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploading}
                onChange={handleEvidenceUpload}
                className="hidden"
              />
            </label>
          </div>
          {evidenceUrls.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {evidenceUrls.map((url, idx) => (
                <div key={`${url}-${idx}`} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-white/15">
                  <img src={url} alt={`Evidence ${idx + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove evidence ${idx + 1}`}
                    onClick={() => setEvidenceUrls((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/70 text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Reports are logged to the protected {supabaseConnected ? 'Admin Moderation dashboard' : 'Demo Admin Moderation dashboard'}. In an urgent physical safety situation, contact local authorities immediately.
          </span>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || uploading}
            className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 disabled:opacity-50"
          >
            {submitting ? 'Submitting...' : 'Submit Report'}
          </button>
        </div>
      </form>
    </div>
  );
};
