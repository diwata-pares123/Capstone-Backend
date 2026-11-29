import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  loadSharedAccount,
} from './helpers/test-client';

// Covers GET/PATCH /auth/me/marketing-preference (apps/api/src/auth/auth.controller.ts,
// apps/api/src/auth/auth.service.ts's getMarketingPreference/updateMarketingPreference).
// Settings page's Marketing emails toggle previously flipped local React
// state only, no backend call at all -- this is the real persistence fix.
// Pet-Owner-scoped (@Roles(4)): a customer consent setting, not something a
// staff account needs.
describe('Marketing email preference', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    // Fresh account, not the shared po -- this test flips the preference,
    // and the shared account is reused across the whole suite run.
    po = await createTestAccount('marketing-po', 4);
  });

  it('defaults to opted in for a freshly signed-up Pet Owner', async () => {
    const res = await api.get('/auth/me/marketing-preference', {
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
    expect(res.data.marketing_opt_in).toBe(true);
  });

  it('persists an opt-out and reads it back on a separate request', async () => {
    const update = await api.patch(
      '/auth/me/marketing-preference',
      { marketing_opt_in: false },
      { headers: authHeader(po.accessToken) },
    );
    expect(update.status).toBe(200);
    expect(update.data.success).toBe(true);
    expect(update.data.marketing_opt_in).toBe(false);
    expect(update.data.message).toBe('Preference saved.');

    const read = await api.get('/auth/me/marketing-preference', {
      headers: authHeader(po.accessToken),
    });
    expect(read.data.marketing_opt_in).toBe(false);

    // Flip it back so this test is independently re-runnable against the
    // same account in isolation, same spirit as every other spec file's
    // own cleanup.
    const restore = await api.patch(
      '/auth/me/marketing-preference',
      { marketing_opt_in: true },
      { headers: authHeader(po.accessToken) },
    );
    expect(restore.data.marketing_opt_in).toBe(true);
  });

  // GAP FOUND via this test, confirmed systemic and pre-existing, NOT
  // fixed here: main.ts's global ValidationPipe has
  // enableImplicitConversion: true, which runs any value for a
  // boolean-typed field through plain JS Boolean(value) before
  // @IsBoolean() ever validates it. Boolean(x) is true for literally
  // everything except exactly false/0/""/null/undefined/NaN, so
  // @IsBoolean() can never actually reject a genuinely invalid value on
  // this field, or on any other @IsBoolean() DTO field in this app
  // (process-payment.dto.ts, care-completion.dto.ts,
  // routine-completion.dto.ts, update-product.dto.ts, promotion.dto.ts
  // all share the exact same global pipe). Documents the real, current
  // behavior rather than the ideal one this DTO's decorator implies.
  it('silently coerces a non-boolean value via the global pipe (same gap as every other boolean field in this codebase)', async () => {
    const truthy = await api.patch(
      '/auth/me/marketing-preference',
      { marketing_opt_in: 'no thanks' },
      { headers: authHeader(po.accessToken) },
    );
    expect(truthy.status).toBe(200);
    expect(truthy.data.marketing_opt_in).toBe(true); // Boolean('no thanks') === true

    const falsy = await api.patch(
      '/auth/me/marketing-preference',
      { marketing_opt_in: 0 },
      { headers: authHeader(po.accessToken) },
    );
    expect(falsy.status).toBe(200);
    expect(falsy.data.marketing_opt_in).toBe(false); // Boolean(0) === false

    // Restore to the account's real default for isolation from other tests.
    await api.patch(
      '/auth/me/marketing-preference',
      { marketing_opt_in: true },
      { headers: authHeader(po.accessToken) },
    );
  });

  it('rejects a staff account (Pet Owner only)', async () => {
    const getRes = await api.get('/auth/me/marketing-preference', {
      headers: authHeader(bo.accessToken),
    });
    expect(getRes.status).toBe(403);

    const patchRes = await api.patch(
      '/auth/me/marketing-preference',
      { marketing_opt_in: false },
      { headers: authHeader(bo.accessToken) },
    );
    expect(patchRes.status).toBe(403);
  });
});
