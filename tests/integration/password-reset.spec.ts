import * as crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  ROLE,
} from './helpers/test-client';

// There's no read API for a raw reset token by design -- it only ever
// exists in the emailed link. To test resetPassword's redemption logic
// without a live mail inbox, these tests insert a known token/hash pair
// directly (admin client), the same way other specs insert data with no
// corresponding creation-readback API.
const admin = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
);

async function insertResetToken(
  userId: string,
  rawToken: string,
  expiresAt: Date,
  usedAt: Date | null = null,
): Promise<void> {
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const { error } = await admin
    .schema('core')
    .from('password_reset_tokens')
    .insert({
      user_id: userId,
      token_hash: tokenHash,
      expires_at: expiresAt.toISOString(),
      used_at: usedAt ? usedAt.toISOString() : null,
    });
  if (error)
    throw new Error(`Failed to seed test reset token: ${error.message}`);
}

describe('Password reset', () => {
  let account: TestAccount;

  beforeAll(async () => {
    account = await createTestAccount('pwreset', ROLE.PET_OWNER);
  });

  it('POST /auth/forgot-password returns the same generic message for a real account and a non-existent one', async () => {
    const realRes = await api.post('/auth/forgot-password', {
      email: account.email,
    });
    expect(realRes.status).toBe(201);
    expect(realRes.data.success).toBe(true);

    const fakeRes = await api.post('/auth/forgot-password', {
      email: `no-such-user-${Date.now()}@mailinator.com`,
    });
    expect(fakeRes.status).toBe(201);
    expect(fakeRes.data.message).toBe(realRes.data.message);
  });

  it('POST /auth/reset-password with a valid token sets a new password that actually works for login', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await insertResetToken(account.userId, rawToken, expiresAt);
    const newPassword = 'ResetByIT789!';

    const resetRes = await api.post('/auth/reset-password', {
      token: rawToken,
      new_password: newPassword,
    });
    expect(resetRes.status).toBe(201);
    expect(resetRes.data.success).toBe(true);

    const loginRes = await api.post('/auth/login', {
      email: account.email,
      password: newPassword,
    });
    expect(loginRes.status).toBe(201);
    expect(loginRes.data.data.access_token).toBeTruthy();

    // Single-use: the same token must not work a second time.
    const replayRes = await api.post('/auth/reset-password', {
      token: rawToken,
      new_password: 'AnotherPass123!',
    });
    expect(replayRes.status).toBe(401);
  });

  it('POST /auth/reset-password rejects an expired token', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiredAt = new Date(Date.now() - 60 * 1000); // 1 minute in the past
    await insertResetToken(account.userId, rawToken, expiredAt);

    const res = await api.post('/auth/reset-password', {
      token: rawToken,
      new_password: 'ShouldNotApply123!',
    });
    expect(res.status).toBe(401);
  });

  it('POST /auth/reset-password rejects an unknown token', async () => {
    const res = await api.post('/auth/reset-password', {
      token: 'not-a-real-token',
      new_password: 'ShouldNotApply123!',
    });
    expect(res.status).toBe(401);
  });
});
