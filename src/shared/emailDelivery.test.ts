import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmailVerificationUrl,
  getEmailDeliveryConfig,
  hashEmailVerificationToken,
  sendEmailVerification,
} from '../server/emailDelivery';

const validEnv = {
  NODE_ENV: 'production',
  BREVO_API_KEY: 'test-secret-key',
  EMAIL_FROM: 'verify@example.com',
  EMAIL_FROM_NAME: 'SHARESPACE',
  APP_URL: 'https://sharespace.example.com',
} as NodeJS.ProcessEnv;

test('email delivery configuration requires API key, sender, and HTTPS app URL in production', () => {
  assert.equal(getEmailDeliveryConfig(validEnv)?.fromEmail, 'verify@example.com');
  assert.equal(getEmailDeliveryConfig({ ...validEnv, BREVO_API_KEY: '' }), null);
  assert.equal(getEmailDeliveryConfig({ ...validEnv, EMAIL_FROM: 'not-an-email' }), null);
  assert.equal(getEmailDeliveryConfig({ ...validEnv, APP_URL: 'http://sharespace.example.com' }), null);
});

test('verification token hashes are stable and links use the configured application origin', () => {
  const token = 'a'.repeat(40);
  assert.equal(hashEmailVerificationToken(token), hashEmailVerificationToken(token));
  assert.notEqual(hashEmailVerificationToken(token), hashEmailVerificationToken('b'.repeat(40)));
  const url = new URL(buildEmailVerificationUrl(token, 'https://sharespace.example.com'));
  assert.equal(url.origin, 'https://sharespace.example.com');
  assert.equal(url.pathname, '/api/auth/verify-email');
  assert.equal(url.searchParams.get('token'), token);
});

test('Brevo delivery sends a transactional message without exposing the API key in the body', async () => {
  let capturedUrl = '';
  let capturedHeaders: HeadersInit | undefined;
  let capturedBody: Record<string, unknown> = {};
  const fetchStub: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedHeaders = init?.headers;
    capturedBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ messageId: 'test-message-id' }), { status: 201 });
  };

  await sendEmailVerification(
    { email: 'member@example.com', displayName: 'Sam Member', token: 'x'.repeat(40) },
    validEnv,
    fetchStub
  );

  assert.equal(capturedUrl, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(new Headers(capturedHeaders).get('api-key'), 'test-secret-key');
  assert.equal(capturedBody.subject, 'Verify your SHARESPACE email');
  assert.equal(JSON.stringify(capturedBody).includes('test-secret-key'), false);
  assert.deepEqual(capturedBody.to, [{ email: 'member@example.com', name: 'Sam Member' }]);
});

test('Brevo provider failures fail closed', async () => {
  const fetchStub: typeof fetch = async () => new Response('provider error', { status: 401 });
  await assert.rejects(
    sendEmailVerification(
      { email: 'member@example.com', displayName: 'Sam', token: 'y'.repeat(40) },
      validEnv,
      fetchStub
    ),
    /provider rejected/
  );
});
