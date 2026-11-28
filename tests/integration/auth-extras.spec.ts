import {
  api,
  authHeader,
  createTestAccount,
  loadSharedAccount,
  ROLE,
  TestAccount,
} from './helpers/test-client';

// Covers apps/api/src/auth/auth.controller.ts's remaining endpoints. Excludes
// google-sync deliberately — real OAuth consent flow, not scriptable safely.
describe('Auth — change-password and me', () => {
  it('GET /auth/me returns the authenticated Business Owner/Front Desk profile', async () => {
    const bo = loadSharedAccount('bo');
    const res = await api.get('/auth/me', {
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.data.user_id).toBe(bo.userId);
  });

  it('GET /auth/me rejects a Pet Owner (staff-only endpoint)', async () => {
    const po = loadSharedAccount('po');
    const res = await api.get('/auth/me', {
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(403);
  });

  it('POST /auth/change-password changes the password and the new one works for login', async () => {
    // Uses a freshly created account, not the shared one — changing the
    // shared account's password would break every other spec file relying
    // on its original credentials being stable.
    const account = await createTestAccount('pwchange', ROLE.PET_OWNER);
    const newPassword = 'NewTestPass456!';

    const changeRes = await api.post(
      '/auth/change-password',
      { current_password: account.password, new_password: newPassword },
      { headers: authHeader(account.accessToken) },
    );
    expect(changeRes.status).toBe(201);

    const loginRes = await api.post('/auth/login', {
      email: account.email,
      password: newPassword,
    });
    expect(loginRes.status).toBe(201);
    expect(loginRes.data.data.access_token).toBeDefined();

    const oldLoginRes = await api.post('/auth/login', {
      email: account.email,
      password: account.password,
    });
    expect(oldLoginRes.status).toBe(401);
  });
});

describe('Auth — refresh token', () => {
  it('POST /auth/login returns a refresh_token, and POST /auth/refresh exchanges it for a new, working access_token', async () => {
    const account = await createTestAccount('refresh', ROLE.PET_OWNER);

    const loginRes = await api.post('/auth/login', {
      email: account.email,
      password: account.password,
    });
    expect(loginRes.status).toBe(201);
    expect(loginRes.data.data.refresh_token).toBeTruthy();

    const refreshRes = await api.post('/auth/refresh', {
      refresh_token: loginRes.data.data.refresh_token,
    });
    expect(refreshRes.status).toBe(201);
    expect(refreshRes.data.data.access_token).toBeTruthy();
    expect(refreshRes.data.data.refresh_token).toBeTruthy();

    // The new access_token must actually work against a real, pet-owner-
    // accessible, Gateway-guarded endpoint -- not just look well-formed.
    const bookingsRes = await api.get('/booking/my-bookings', {
      headers: authHeader(refreshRes.data.data.access_token),
    });
    expect(bookingsRes.status).toBe(200);
  });

  it('POST /auth/refresh rejects a garbage refresh_token', async () => {
    const res = await api.post('/auth/refresh', {
      refresh_token: 'not-a-real-refresh-token',
    });
    expect(res.status).toBe(401);
  });
});
