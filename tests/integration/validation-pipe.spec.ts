import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  clearCart,
  loadSharedAccount,
  registerTestItem,
  deactivateTestItem,
} from './helpers/test-client';

// Covers the new global ValidationPipe (apps/api/src/main.ts) — previously
// zero framework-level input validation existed anywhere in this API.
describe('Global input validation (ValidationPipe)', () => {
  let bo: TestAccount;
  let po: TestAccount;
  // Test-suite hygiene: deactivates every item this file registers instead
  // of leaving it in the catalog forever (same reasoning as
  // inventory-catalog.spec.ts).
  const createdItemIds: string[] = [];

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  afterEach(async () => {
    // Clear the shared po account's cart before deactivating — several tests
    // here add an item to cart without ever reaching a successful checkout
    // (that's what they're testing), which would otherwise leave a cart row
    // pointing at an item this cleanup is about to deactivate, corrupting
    // every later test that shares this same po account's cart.
    await clearCart(po.accessToken).catch(() => {});
    while (createdItemIds.length > 0) {
      const itemId = createdItemIds.pop()!;
      await deactivateTestItem(bo, itemId).catch(() => {});
    }
  });

  it('rejects a missing required field with a real, field-level 400', async () => {
    const res = await api.post('/auth/signup', {
      email: `it-val-${Date.now()}@mailinator.com`,
      // password omitted
      name: 'No Password',
      role_id: 4,
    });
    expect(res.status).toBe(400);
    expect(res.data.message).toEqual(
      expect.arrayContaining([expect.stringMatching(/password/i)]),
    );
  });

  it('rejects an invalid email format', async () => {
    const res = await api.post('/auth/login', {
      email: 'not-an-email',
      password: 'whatever',
    });
    expect(res.status).toBe(400);
    expect(res.data.message).toEqual(
      expect.arrayContaining([expect.stringMatching(/email/i)]),
    );
  });

  it('rejects a genuinely invalid value for a numeric field', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.post(
      '/shop/cart',
      { item_id: itemId, quantity: 'not-a-number' },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.message).toEqual(
      expect.arrayContaining([expect.stringMatching(/quantity/i)]),
    );
  });

  it('still accepts a numeric value sent as a string (enableImplicitConversion), matching pre-validation behavior', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.post(
      '/shop/cart',
      { item_id: itemId, quantity: '3' },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(201);
  });

  it('silently strips an unknown extra field instead of erroring (whitelist, not forbidNonWhitelisted)', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.post(
      '/shop/cart',
      { item_id: itemId, quantity: 1, this_field_does_not_exist: 'garbage' },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(201);
  });

  it('a confirmation-gated endpoint with a missing "confirmed" field still gets CONFIRMATION_REQUIRED, not a validation error', async () => {
    // Proves ConfirmActionDto/CheckoutDto/ProcessPaymentDto's "confirmed"
    // field being optional at the validation layer works as intended:
    // omitting it must still reach ConfirmationGuard, not get rejected by
    // ValidationPipe first with a generic message.
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    await api.post(
      '/shop/cart',
      { item_id: itemId, quantity: 1 },
      { headers: authHeader(po.accessToken) },
    );
    const res = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup' },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.error_code).toBe('CONFIRMATION_REQUIRED');
  });
});
