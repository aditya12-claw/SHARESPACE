import crypto from 'node:crypto';

export interface EmailDeliveryConfig {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  appUrl: string;
}

export function getEmailDeliveryConfig(
  env: NodeJS.ProcessEnv = process.env
): EmailDeliveryConfig | null {
  const apiKey = String(env.BREVO_API_KEY || '').trim();
  const fromEmail = String(env.EMAIL_FROM || '').trim().toLowerCase();
  const fromName = String(env.EMAIL_FROM_NAME || 'SHARESPACE').trim();
  const rawAppUrl = String(env.APP_URL || '').trim();

  if (!apiKey || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail) || !rawAppUrl) return null;

  let parsed: URL;
  try {
    parsed = new URL(rawAppUrl);
  } catch {
    return null;
  }

  const isProduction = String(env.NODE_ENV || '').toLowerCase() === 'production'
    || String(env.RAILWAY_ENVIRONMENT || '').toLowerCase() === 'production';
  if (parsed.protocol !== 'https:' && !( !isProduction && parsed.protocol === 'http:')) {
    return null;
  }

  return {
    apiKey,
    fromEmail,
    fromName: fromName || 'SHARESPACE',
    appUrl: parsed.origin,
  };
}

export function hashEmailVerificationToken(token: string): string {
  if (!token || token.length < 20) throw new Error('Invalid email verification token.');
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function buildEmailVerificationUrl(token: string, appUrl: string): string {
  const url = new URL('/api/auth/verify-email', appUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character] || character;
  });
}

export async function sendEmailVerification(
  input: { email: string; displayName: string; token: string },
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const config = getEmailDeliveryConfig(env);
  if (!config) throw new Error('Transactional email delivery is not configured.');

  const verificationUrl = buildEmailVerificationUrl(input.token, config.appUrl);
  const safeName = escapeHtml(input.displayName || 'there');
  const htmlContent =
    '<!doctype html><html><body style="font-family:Arial,sans-serif;color:#172033;line-height:1.6">' +
    '<h2>Verify your SHARESPACE email</h2><p>Hello ' + safeName + ',</p>' +
    '<p>Confirm this email address to activate your SHARESPACE account.</p>' +
    '<p><a href="' + verificationUrl + '" style="display:inline-block;padding:12px 18px;background:#6d4aff;color:#fff;text-decoration:none;border-radius:8px">Verify email</a></p>' +
    '<p>This link expires in 24 hours and can be used once. If you did not create this account, ignore this message.</p>' +
    '<p>SHARESPACE</p></body></html>';
  const textContent =
    'Hello ' + (input.displayName || 'there') + ',\n\n' +
    'Verify your SHARESPACE email using this link:\n' + verificationUrl + '\n\n' +
    'This link expires in 24 hours and can be used once. If you did not create this account, ignore this message.';

  const response = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': config.apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      sender: { name: config.fromName, email: config.fromEmail },
      to: [{ email: input.email, name: input.displayName }],
      subject: 'Verify your SHARESPACE email',
      htmlContent,
      textContent,
      tags: ['sharespace-email-verification'],
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    // Do not include provider response bodies: they can contain recipient or account details.
    throw new Error('Transactional email provider rejected the message.');
  }
}
