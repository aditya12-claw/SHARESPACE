import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, setMemoryAuthToken } from '../lib/api';
import { supabaseAuth } from '../lib/supabase';
import { earlyAccessService, profilesService } from '../lib/supabaseServices';
import type { UserProfile } from '../shared/types';

const AUTH_EMAIL_ENABLED = import.meta.env.VITE_AUTH_EMAIL_ENABLED === 'true';
const PUBLIC_SIGNUP_ENABLED = import.meta.env.VITE_PUBLIC_SIGNUP_ENABLED === 'true';

export const LoginPage: React.FC = () => {
  const {
    navigate,
    refreshAll,
    pushToast,
    demoModeActive,
    supabaseConnected,
    supabaseSchemaPending,
    loginDemo,
  } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showResendConfirm, setShowResendConfirm] = useState(false);
  const [resendingConfirm, setResendingConfirm] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (supabaseConnected) {
        const res = await supabaseAuth.signIn(email, password);
        if (!res.ok || !res.data) {
          throw new Error(res.error || 'Invalid credentials.');
        }
        const prof = await profilesService.getOwnSessionProfile(res.data.user);
        await refreshAll();
        const display = prof.ok && prof.data ? prof.data.user.displayName : 'Member';
        const isAdmin = prof.ok && prof.data ? prof.data.user.role === 'admin' : false;
        pushToast('success', `Welcome back, ${display}.`);
        navigate(isAdmin ? 'admin' : 'dashboard');
      } else {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setMemoryAuthToken(res.token);
        await refreshAll();
        pushToast('success', `Welcome back, ${res.user.displayName}.`);
        navigate(res.user.role === 'admin' ? 'admin' : 'dashboard');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed.';
      if (
        AUTH_EMAIL_ENABLED &&
        (message.toLowerCase().includes('not been confirmed') || message.toLowerCase().includes('verify your email'))
      ) {
        setShowResendConfirm(true);
      }
      pushToast('error', message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!AUTH_EMAIL_ENABLED) {
      pushToast('info', 'Email confirmation delivery is being configured. Please try again after launch setup is complete.');
      return;
    }
    if (!email.trim()) {
      pushToast('error', 'Enter your email address above first.');
      return;
    }
    setResendingConfirm(true);
    try {
      if (supabaseConnected) {
        const res = await supabaseAuth.resendConfirmation(email);
        if (!res.ok) throw new Error(res.error || 'Could not resend confirmation email.');
      } else {
        await apiFetch('/api/auth/resend-verification', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
      }
      pushToast('success', 'If your account needs verification, a confirmation email will be sent. Check your inbox and spam folder.');
      setShowResendConfirm(false);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not resend confirmation.');
    } finally {
      setResendingConfirm(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14 space-y-6">
      <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-6">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Sign in to SHARESPACE
            </h1>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider shrink-0 ${
                supabaseConnected
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              {supabaseConnected ? 'Live Auth' : 'Demo Mode'}
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Access your listings, bookings, messages, and requests.
          </p>
          {supabaseSchemaPending && (
            <p className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200">
              Supabase keys detected, but SQL migrations 001–005 have not been run in your Supabase SQL Editor yet. Using local Demo fallback for now.
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Email address
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
              placeholder="Enter password"
            />
          </div>
          <div className="flex items-center justify-between text-xs">
            {AUTH_EMAIL_ENABLED && (
              <button
                type="button"
                onClick={() => navigate('forgot-password')}
                className="text-violet-600 dark:text-cyan-400 hover:underline"
              >
                Forgot password?
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('signup')}
              className="text-slate-600 dark:text-slate-400 hover:underline"
            >
              Create account
            </button>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
          {showResendConfirm && supabaseConnected && AUTH_EMAIL_ENABLED && (
            <button
              type="button"
              disabled={resendingConfirm}
              onClick={handleResendConfirmation}
              className="w-full py-2 px-3 rounded-lg border border-cyan-500/40 text-xs font-semibold text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-50"
            >
              {resendingConfirm ? 'Sending confirmation...' : 'Resend confirmation email'}
            </button>
          )}
        </form>

        {demoModeActive && !import.meta.env.PROD && (
          <div className="pt-5 border-t border-slate-200 dark:border-white/10 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-cyan-500" aria-hidden="true" />
              Demo Mode Accounts (Local Preview)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Clearly labeled demo personas for testing borrower, owner, and admin flows without external Supabase credentials.
            </p>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => loginDemo('maya.lin@sharespace.demo')}
                className="w-full py-2 px-3 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium text-left hover:bg-slate-50 dark:hover:bg-white/5 flex justify-between"
              >
                <span>Maya Lin (Demo Borrower / Lister)</span>
                <span className="text-cyan-600 dark:text-cyan-400">Use Demo</span>
              </button>
              <button
                type="button"
                onClick={() => loginDemo('alex.rivera@sharespace.demo')}
                className="w-full py-2 px-3 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium text-left hover:bg-slate-50 dark:hover:bg-white/5 flex justify-between"
              >
                <span>Alex Rivera (Demo Resource Owner)</span>
                <span className="text-cyan-600 dark:text-cyan-400">Use Demo</span>
              </button>
              <button
                type="button"
                onClick={() => loginDemo('admin@sharespace.demo')}
                className="w-full py-2 px-3 rounded-lg border border-violet-500/40 text-xs font-medium text-left hover:bg-violet-500/10 flex justify-between"
              >
                <span>Jordan Vance (Demo Admin)</span>
                <span className="text-violet-600 dark:text-violet-300">Admin Demo</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const SignupPage: React.FC = () => {
  const {
    navigate,
    refreshAll,
    pushToast,
    demoModeActive,
    supabaseConnected,
    supabaseSchemaPending,
    loginDemo,
  } = useApp();
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [cityArea, setCityArea] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistCity, setWaitlistCity] = useState('');
  const [waitlistInterest, setWaitlistInterest] = useState<'borrow' | 'lend' | 'both' | 'institution'>('both');
  const [waitlistConsent, setWaitlistConsent] = useState(false);
  const [waitlistWebsite, setWaitlistWebsite] = useState('');
  const [waitlistSubmitting, setWaitlistSubmitting] = useState(false);
  const [waitlistDone, setWaitlistDone] = useState(false);

  const handleWaitlistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (waitlistWebsite.trim()) {
      setWaitlistDone(true);
      return;
    }
    if (!waitlistConsent) {
      pushToast('error', 'Please confirm consent before joining the early access list.');
      return;
    }
    setWaitlistSubmitting(true);
    try {
      let alreadyOnList = false;
      if (supabaseConnected) {
        const result = await earlyAccessService.join({
          email: waitlistEmail,
          cityArea: waitlistCity,
          interest: waitlistInterest,
        });
        if (!result.ok) throw new Error(result.error || 'Unable to join the early access list.');
        alreadyOnList = result.alreadyOnList;
      } else {
        const result = await apiFetch<{ ok: boolean; alreadyOnList: boolean }>('/api/early-access', {
          method: 'POST',
          body: JSON.stringify({
            email: waitlistEmail,
            cityArea: waitlistCity,
            interest: waitlistInterest,
            consentGiven: waitlistConsent,
            website: waitlistWebsite,
          }),
        });
        alreadyOnList = result.alreadyOnList;
      }
      setWaitlistDone(true);
      pushToast(
        'success',
        alreadyOnList
          ? 'This email is already on the SHARESPACE early access list.'
          : 'You are on the SHARESPACE early access list.'
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to join the early access list.');
    } finally {
      setWaitlistSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (import.meta.env.PROD && (!PUBLIC_SIGNUP_ENABLED || !AUTH_EMAIL_ENABLED)) {
      pushToast('info', 'New registrations are opening once verified email delivery is ready.');
      return;
    }
    setSubmitting(true);
    try {
      if (supabaseConnected) {
        const res = await supabaseAuth.signUp({
          email,
          password,
          displayName,
          username,
          cityArea,
        });
        if (!res.ok || !res.data) {
          throw new Error(res.error || 'Could not create account.');
        }
        if (res.data.needsEmailConfirmation) {
          pushToast('info', 'Account created! Check your email inbox to confirm before signing in.');
          navigate('login');
        } else {
          await refreshAll();
          pushToast('success', 'Account created! Welcome to SHARESPACE.');
          navigate('dashboard');
        }
      } else {
        const res = await apiFetch<{
          token?: string;
          user?: UserProfile;
          emailVerificationPreviewToken?: string;
          requiresEmailVerification?: boolean;
        }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ displayName, username, email, cityArea, password }),
        });
        if (res.requiresEmailVerification) {
          pushToast('success', 'Account created. Check your inbox and verify your email before signing in.');
          navigate('login');
          return;
        }
        if (!res.token || !res.user) {
          throw new Error('Account response was incomplete. Please try again.');
        }
        setMemoryAuthToken(res.token);
        await refreshAll();
        pushToast(
          'success',
          res.emailVerificationPreviewToken
            ? `Account created! Verify email in Settings with token: ${res.emailVerificationPreviewToken}`
            : 'Account created! Please verify your email.'
        );
        navigate('dashboard');
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Create your SHARESPACE account
            </h1>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider shrink-0 ${
                supabaseConnected
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              {supabaseConnected ? 'Live Auth' : 'Demo Mode'}
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            New accounts start unverified until email verification is completed.
          </p>
          {supabaseSchemaPending && (
            <p className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200">
              Supabase keys detected, but SQL migrations 001–005 have not been run yet. Creating an account now saves only to local Demo storage.
            </p>
          )}
        </div>

        {import.meta.env.PROD && (!PUBLIC_SIGNUP_ENABLED || !AUTH_EMAIL_ENABLED) && (
          <section className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-4 space-y-3">
            <div>
              <h2 className="font-semibold text-slate-900 dark:text-white">Get early access</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Tell us your area and how you plan to use SHARESPACE. Your details stay private and are used only for launch updates.
              </p>
            </div>
            {waitlistDone ? (
              <p className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-3 text-sm text-emerald-700 dark:text-emerald-300">
                Thanks — your early access interest has been recorded. No confirmation email is sent from this form.
              </p>
            ) : (
              <form onSubmit={handleWaitlistSubmit} className="space-y-3">
                <div>
                  <label htmlFor="waitlist-email" className="block text-xs font-medium mb-1">Email address</label>
                  <input
                    id="waitlist-email"
                    type="email"
                    required
                    maxLength={254}
                    value={waitlistEmail}
                    onChange={(e) => setWaitlistEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="waitlist-city" className="block text-xs font-medium mb-1">City or campus area</label>
                  <input
                    id="waitlist-city"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={waitlistCity}
                    onChange={(e) => setWaitlistCity(e.target.value)}
                    placeholder="e.g. Bhopal or Central Campus"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="waitlist-interest" className="block text-xs font-medium mb-1">How will you use SHARESPACE?</label>
                  <select
                    id="waitlist-interest"
                    value={waitlistInterest}
                    onChange={(e) => setWaitlistInterest(e.target.value as typeof waitlistInterest)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
                  >
                    <option value="borrow">I want to borrow items</option>
                    <option value="lend">I can lend items</option>
                    <option value="both">Both borrow and lend</option>
                    <option value="institution">College or institution partnership</option>
                  </select>
                </div>
                <label className="flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={waitlistConsent}
                    onChange={(e) => setWaitlistConsent(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>I agree SHARESPACE may contact me about early access and launch updates. My email and area are not publicly visible.</span>
                </label>
                <input
                  type="text"
                  value={waitlistWebsite}
                  onChange={(e) => setWaitlistWebsite(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="hidden"
                />
                <button
                  type="submit"
                  disabled={waitlistSubmitting || !waitlistConsent}
                  className="w-full rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {waitlistSubmitting ? 'Joining...' : 'Join early access'}
                </button>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  No email confirmation is sent yet. You can review how information is used in the <button type="button" onClick={() => navigate('privacy')} className="underline hover:text-violet-600">Privacy Policy</button>.
                </p>
              </form>
            )}
          </section>
        )}
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="signup-name" className="block text-xs font-medium mb-1">
              Display Name
            </label>
            <input
              id="signup-name"
              type="text"
              required
              minLength={2}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Elena Gomez"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="signup-username" className="block text-xs font-medium mb-1">
              Username
            </label>
            <input
              id="signup-username"
              type="text"
              required
              minLength={3}
              pattern="[a-zA-Z0-9_]+"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="elenagomez"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="signup-email" className="block text-xs font-medium mb-1">
              Email
            </label>
            <input
              id="signup-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="elena@campus.edu"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="signup-area" className="block text-xs font-medium mb-1">
              General City or Campus Area (never exact address)
            </label>
            <input
              id="signup-area"
              type="text"
              required
              value={cityArea}
              onChange={(e) => setCityArea(e.target.value)}
              placeholder="e.g. North Campus"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <div>
            <label htmlFor="signup-password" className="block text-xs font-medium mb-1">
              Password (8+ characters)
            </label>
            <input
              id="signup-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || (import.meta.env.PROD && (!PUBLIC_SIGNUP_ENABLED || !AUTH_EMAIL_ENABLED || !supabaseConnected))}
            className="w-full py-2.5 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 disabled:opacity-50"
          >
            {submitting
              ? 'Creating Account...'
              : import.meta.env.PROD && (!PUBLIC_SIGNUP_ENABLED || !AUTH_EMAIL_ENABLED || !supabaseConnected)
                ? 'Registration opening soon'
                : 'Create Account'}
          </button>
        </form>

        <div className="flex items-center justify-between text-xs pt-2">
          <span className="text-slate-500 dark:text-slate-400">Already registered?</span>
          <button
            type="button"
            onClick={() => navigate('login')}
            className="font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
          >
            Sign in instead
          </button>
        </div>

        {demoModeActive && !import.meta.env.PROD && (
          <div className="pt-4 border-t border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => loginDemo('maya.lin@sharespace.demo')}
              className="w-full py-2 px-3 rounded-lg border border-cyan-500/40 text-xs font-semibold text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/10"
            >
              Or enter Demo Mode instantly as Maya Lin
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const { navigate, pushToast, supabaseConnected } = useApp();
  const [email, setEmail] = useState('');
  const [demoToken, setDemoToken] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (import.meta.env.PROD && !AUTH_EMAIL_ENABLED) {
      pushToast('info', 'Password reset email will be available after email delivery setup is complete.');
      return;
    }
    try {
      if (supabaseConnected) {
        const res = await supabaseAuth.requestPasswordReset(
          email,
          `${window.location.origin}/#reset-password`
        );
        if (!res.ok) throw new Error(res.error || 'Unable to send reset email.');
        pushToast('info', 'Password reset instructions sent to your email.');
      } else {
        const res = await apiFetch<{ message: string; demoResetToken?: string }>(
          '/api/auth/forgot-password',
          {
            method: 'POST',
            body: JSON.stringify({ email }),
          }
        );
        setDemoToken(res.demoResetToken || null);
        pushToast('info', res.message);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to process reset request.');
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Reset your password
        </h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-medium mb-1">
              Account Email
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          {import.meta.env.PROD && !AUTH_EMAIL_ENABLED && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
              Password reset email is being configured. Please use your existing password to sign in.
            </p>
          )}
          <button
            type="submit"
            disabled={import.meta.env.PROD && !AUTH_EMAIL_ENABLED}
            className="w-full py-2.5 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold disabled:opacity-50"
          >
            {import.meta.env.PROD && !AUTH_EMAIL_ENABLED
              ? 'Email recovery opening soon'
              : supabaseConnected ? 'Send Password Reset Email' : 'Request Reset Token'}
          </button>
        </form>
        {demoToken && !supabaseConnected && (
          <div className="p-3 rounded-lg bg-slate-100 dark:bg-white/5 text-xs space-y-2">
            <p className="font-medium">Demo Mode Reset Token:</p>
            <p className="font-mono break-all text-cyan-600 dark:text-cyan-400">{demoToken}</p>
            <button
              type="button"
              onClick={() => navigate('reset-password', demoToken)}
              className="text-violet-600 dark:text-cyan-400 font-semibold underline"
            >
              Continue to Reset Password
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => navigate('login')}
          className="text-xs text-slate-500 hover:underline"
        >
          Back to Sign In
        </button>
      </div>
    </div>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const { viewParam, navigate, pushToast, supabaseConnected } = useApp();
  const [token, setToken] = useState(viewParam || '');
  const [newPassword, setNewPassword] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (supabaseConnected) {
        const res = await supabaseAuth.updatePassword(newPassword);
        if (!res.ok) throw new Error(res.error || 'Password update failed.');
        pushToast('success', 'Password updated successfully.');
        navigate('dashboard');
      } else {
        await apiFetch('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token, newPassword }),
        });
        pushToast('success', 'Password updated. Please sign in.');
        navigate('login');
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Reset failed.');
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Set New Password
        </h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          {!supabaseConnected && (
            <div>
              <label htmlFor="reset-token" className="block text-xs font-medium mb-1">
                Reset Token
              </label>
              <input
                id="reset-token"
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm font-mono"
              />
            </div>
          )}
          <div>
            <label htmlFor="reset-pass" className="block text-xs font-medium mb-1">
              New Password (8+ chars)
            </label>
            <input
              id="reset-pass"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold"
          >
            Update Password
          </button>
        </form>
      </div>
    </div>
  );
};
