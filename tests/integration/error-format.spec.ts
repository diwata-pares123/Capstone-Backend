import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  clearCart,
  loadSharedAccount,
  registerTestItem,
  deactivateTestItem,
} from './helpers/test-client';

// Covers apps/api/src/filters/all-exceptions.filter.ts and the throw sites
// across all 4 microservices converted to the {statusCode, message} form.
// A deliberate business-rule rejection must surface its real message; a raw
// DB error must stay masked behind the generic SERVICE_ERROR response.
describe('Exception formatting', () => {
  let bo: TestAccount;
  let po: TestAccount;
  // Test-suite hygiene: deactivates every item this file registers instead
  // of leaving it in the catalog forever (same reasoning as
  // inventory-catalog.spec.ts). Also clears the shared po account's cart
  // first — the insufficient-stock test below deliberately fails checkout,
  // which would otherwise leave a cart row pointing at an item this cleanup
  // is about to deactivate, corrupting later tests that share this account.
  const createdItemIds: string[] = [];

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  afterEach(async () => {
    await clearCart(po.accessToken).catch(() => {});
    while (createdItemIds.length > 0) {
      const itemId = createdItemIds.pop()!;
      await deactivateTestItem(bo, itemId).catch(() => {});
    }
  });

  it('a deliberate business-rule rejection (empty cart) surfaces its real message with the right status', async () => {
    await clearCart(po.accessToken);
    const res = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup', confirmed: true },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.message).toBe('Cart is empty.');
    expect(res.data.error_code).toBe('BAD_REQUEST');
    expect(res.data.success).toBe(false);
  });

  it('a deliberate conflict rejection (insufficient stock) returns 409 with the real message', async () => {
    const itemId = await registerTestItem(bo, 1);
    createdItemIds.push(itemId);
    await api.post(
      '/shop/cart',
      { item_id: itemId, quantity: 999 },
      { headers: authHeader(po.accessToken) },
    );

    const res = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup', confirmed: true },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(409);
    expect(res.data.error_code).toBe('CONFLICT');
    expect(res.data.message).toContain('Insufficient stock');
  });

  it('a genuine raw DB error (duplicate barcode, unique constraint) stays masked behind a generic 500', async () => {
    const barcode = `it-dup-${Date.now()}`;
    const first = await api.post(
      '/inventory',
      {
        barcode,
        item_name: 'Dup Test A',
        category: 'consumables',
        stock_quantity: 1,
        unit_price: 10,
        confirm_password: bo.password,
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(first.status).toBe(201);

    const second = await api.post(
      '/inventory',
      {
        barcode,
        item_name: 'Dup Test B',
        category: 'consumables',
        stock_quantity: 1,
        unit_price: 10,
        confirm_password: bo.password,
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(second.status).toBe(500);
    expect(second.data.error_code).toBe('SERVICE_ERROR');
    expect(second.data.message).not.toContain('constraint'); // no internal schema detail leaked

    // Only "Dup Test A" ever actually got created — the duplicate insert
    // that produced the 500 never persisted anything.
    createdItemIds.push(first.data.item_id);
  });

  it('validation-style rejection (invalid service_type) returns 400 with the allowed-values message', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.post(
      '/inventory/service-supplies',
      { service_type: 'not_a_real_type', item_id: itemId, uses_per_item: 1 },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.message).toContain('service_type must be one of');
  });
});
