import React, { useEffect, useState } from 'react';
import { BadgeCheck, Sparkles } from 'lucide-react';
import { supabaseAuth } from '../lib/supabase';
import { formatINR } from '../shared/currency';

interface PaymentConfig {
  enabled: boolean;
  amount: number;
  currency: string;
  durationDays: number;
  keyId?: string;
}

interface RazorpaySuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill?: { name?: string; email?: string };
  theme?: { color?: string };
  handler: (response: RazorpaySuccess) => void | Promise<void>;
  modal?: { ondismiss?: () => void };
}

type RazorpayCheckout = {
  open: () => void;
  on?: (event: string, callback: (response: { error?: { description?: string } }) => void) => void;
};

type RazorpayConstructor = new (options: RazorpayOptions) => RazorpayCheckout;

async function loadRazorpayCheckout(): Promise<RazorpayConstructor> {
  const getConstructor = () => (window as Window & { Razorpay?: RazorpayConstructor }).Razorpay;
  const existing = getConstructor();
  if (existing) return existing;

  await new Promise<void>((resolve, reject) => {
    const current = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout="true"]');
    if (current) {
      current.addEventListener('load', () => resolve(), { once: true });
      current.addEventListener('error', () => reject(new Error('Payment checkout could not load.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Payment checkout could not load. Please check your connection.'));
    document.body.appendChild(script);
  });

  const loaded = getConstructor();
  if (!loaded) throw new Error('Payment checkout did not initialise.');
  return loaded;
}

async function paymentRequest<T>(path: string, accessToken: string, body?: Record<string, string>): Promise<T> {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: 'Bearer ' + accessToken,
      'X-Requested-With': 'XMLHttpRequest',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    credentials: 'same-origin',
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(String(payload.error || 'Payment request failed.'));
  return payload as T;
}

export const FeaturedListingPayment: React.FC<{
  resourceId: string;
  resourceTitle: string;
  resourceStatus: string;
  isFeatured: boolean;
  onSuccess: () => void | Promise<void>;
}> = ({ resourceId, resourceTitle, resourceStatus, isFeatured, onSuccess }) => {
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [paying, setPaying] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/payments/config', { headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) throw new Error('Payment configuration is unavailable.');
        return response.json() as Promise<PaymentConfig>;
      })
      .then((result) => {
        if (active) setConfig(result);
      })
      .catch(() => {
        if (active) setConfig({ enabled: false, amount: 4900, currency: 'INR', durationDays: 7 });
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => { active = false; };
  }, []);

  const startPayment = async () => {
    setMessage('');
    setPaying(true);
    try {
      const session = await supabaseAuth.getSession();
      if (!session?.access_token || !session.user.email_confirmed_at) {
        throw new Error('Sign in with a verified email before purchasing a listing boost.');
      }
      const Razorpay = await loadRazorpayCheckout();
      const order = await paymentRequest<{
        id: string;
        amount: number;
        currency: string;
        keyId: string;
        name: string;
        description: string;
      }>('/api/payments/razorpay/order', session.access_token, { resourceId });

      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: order.name,
        description: '7-day Featured Listing: ' + resourceTitle,
        order_id: order.id,
        prefill: { email: session.user.email || undefined },
        theme: { color: '#7c3aed' },
        handler: async (payment) => {
          try {
            await paymentRequest('/api/payments/razorpay/verify', session.access_token, {
              resourceId,
              razorpay_order_id: payment.razorpay_order_id,
              razorpay_payment_id: payment.razorpay_payment_id,
              razorpay_signature: payment.razorpay_signature,
            });
            setMessage('Payment verified. Your listing is now featured for 7 days.');
            await onSuccess();
          } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Payment received, but verification is pending. Please do not pay again.');
          } finally {
            setPaying(false);
          }
        },
        modal: { ondismiss: () => setPaying(false) },
      });
      checkout.on?.('payment.failed', (event) => {
        setMessage(event.error?.description || 'Payment did not complete.');
        setPaying(false);
      });
      checkout.open();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to start checkout.');
      setPaying(false);
    }
  };

  if (resourceStatus !== 'active') return null;
  if (isFeatured) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
        <BadgeCheck className="w-3.5 h-3.5" aria-hidden="true" />
        Featured boost active
      </span>
    );
  }

  return (
    <div className="mt-2 space-y-1.5">
      {config?.enabled ? (
        <button
          type="button"
          onClick={startPayment}
          disabled={paying || loadingConfig}
          className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 px-3 py-2 text-xs font-semibold text-violet-700 dark:text-cyan-300 hover:bg-violet-500/10 disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          {paying ? 'Opening secure checkout...' : 'Feature for ' + formatINR((config.amount || 4900) / 100) + ' · ' + config.durationDays + ' days'}
        </button>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          Featured boost · ₹49 / 7 days · checkout opening soon
        </span>
      )}
      {message && (
        <p role="status" className="max-w-sm text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">{message}</p>
      )}
    </div>
  );
};
