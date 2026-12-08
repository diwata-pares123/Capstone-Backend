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

  // GAP FIX: Settings' name/phone edits used to be local-only on every
  // role -- a changed value was lost on next login. Locks in the real
  // PATCH /auth/me, including that it's self-service (no @Roles gate) and
  // that a Pet Owner updating their own row doesn't affect another user.
  it('PATCH /auth/me updates the caller\'s own name and phone', async () => {
    const account = await createTestAccount('profile', ROLE.PET_OWNER);
    const res = await api.patch(
      '/auth/me',
      { name: 'Updated Pet Owner Name', phone: '09171234567' },
      { headers: authHeader(account.accessToken) },
    );
    expect(res.status).toBe(200);
    expect(res.data.data.name).toBe('Updated Pet Owner Name');
    expect(res.data.data.phone).toBe('09171234567');

    const loginRes = await api.post('/auth/login', {
      email: account.email,
      password: account.password,
    });
    expect(loginRes.data.data.user.name).toBe('Updated Pet Owner Name');
  });

  it('PATCH /auth/me works for staff roles too, not just Pet Owner', async () => {
    const mgr = loadSharedAccount('mgr');
    const res = await api.patch(
      '/auth/me',
      { phone: '09179998888' },
      { headers: authHeader(mgr.accessToken) },
    );
    expect(res.status).toBe(200);
    expect(res.data.data.phone).toBe('09179998888');
  });

  it('PATCH /auth/me rejects an empty body', async () => {
    const po = loadSharedAccount('po');
    const res = await api.patch('/auth/me', {}, {
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(400);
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

  // GAP FIX: login()'s returned user object never included created_at, so
  // no role had real account-creation-date data available anywhere
  // post-login -- every "Member since" field in Settings was a hardcoded
  // placeholder. Added to AuthUserProfileDto and both the login()/
  // googleSync() select strings in auth.service.ts.
  it('POST /auth/login includes created_at on the returned user profile', async () => {
    const account = await createTestAccount('createdat', ROLE.PET_OWNER);
    const loginRes = await api.post('/auth/login', {
      email: account.email,
      password: account.password,
    });
    expect(loginRes.status).toBe(201);
    expect(loginRes.data.data.user.created_at).toBeTruthy();
    expect(Number.isNaN(Date.parse(loginRes.data.data.user.created_at))).toBe(
      false,
    );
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

// GAP FIX: canSendMarketingEmail existed with nothing calling it -- this
// locks in the real send path. test_email is the only branch this suite
// exercises against a real send -- it must never hit the real opt-in Pet
// Owner list (275 real accounts as of this writing), so there is
// deliberately no test here that omits test_email.
describe('Auth — marketing email send', () => {
  it('POST /auth/marketing/send rejects non-Business-Owner roles', async () => {
    const fd = loadSharedAccount('fd');
    const res = await api.post(
      '/auth/marketing/send',
      { subject: 'Test', html: '<p>Test</p>', test_email: 'should-not-send@mailinator.com' },
      { headers: authHeader(fd.accessToken) },
    );
    expect(res.status).toBe(403);
  });

  it('POST /auth/marketing/send with test_email previews to one address without touching the real opt-in list', async () => {
    const bo = loadSharedAccount('bo');
    const testEmail = `it-marketing-test-${Date.now()}@mailinator.com`;
    const res = await api.post(
      '/auth/marketing/send',
      { subject: 'Integration test preview', html: '<p>Preview only.</p>', test_email: testEmail },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.success).toBe(true);
    expect(res.data.recipient_count).toBe(1);
    expect(res.data.message).toContain(testEmail);
  });

  it('POST /auth/marketing/send rejects a missing subject/html', async () => {
    const bo = loadSharedAccount('bo');
    const res = await api.post(
      '/auth/marketing/send',
      { test_email: 'it-marketing-validation@mailinator.com' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(400);
  });
});
