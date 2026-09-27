import { api, authHeader, clearCart, loadSharedAccount, registerTestItem, TestAccount } from './helpers/test-client';

// Covers apps/api/src/filters/all-exceptions.filter.ts and the throw sites
// across all 4 microservices converted to the {statusCode, message} form.
// A deliberate business-rule rejection must surface its real message; a raw
// DB error must stay masked behind the generic SERVICE_ERROR response.
describe('Exception formatting', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('a deliberate business-rule rejection (empty cart) surfaces its real message with the right status', async () => {
    await clearCart(po.accessToken);
    const res = await api.post('/shop/checkout', { delivery_method: 'pickup', confirmed: true }, { headers: authHeader(po.accessToken) });
    expect(res.status).toBe(400);
    expect(res.data.message).toBe('Cart is empty.');
    expect(res.data.error_code).toBe('BAD_REQUEST');
    expect(res.data.success).toBe(false);
  });

  it('a deliberate conflict rejection (insufficient stock) returns 409 with the real message', async () => {
    const itemId = await registerTestItem(bo.accessToken, 1);
    await api.post('/shop/cart', { item_id: itemId, quantity: 999 }, { headers: authHeader(po.accessToken) });

    const res = await api.post('/shop/checkout', { delivery_method: 'pickup', confirmed: true }, { headers: authHeader(po.accessToken) });
    expect(res.status).toBe(409);
    expect(res.data.error_code).toBe('CONFLICT');
    expect(res.data.message).toContain('Insufficient stock');
  });

  it('a genuine raw DB error (duplicate barcode, unique constraint) stays masked behind a generic 500', async () => {
    const barcode = `it-dup-${Date.now()}`;
    const first = await api.post(
      '/inventory',
      { barcode, item_name: 'Dup Test A', category: 'consumables', stock_quantity: 1, unit_price: 10 },
      { headers: authHeader(bo.accessToken) },
    );
    expect(first.status).toBe(201);

    const second = await api.post(
      '/inventory',
      { barcode, item_name: 'Dup Test B', category: 'consumables', stock_quantity: 1, unit_price: 10 },
      { headers: authHeader(bo.accessToken) },
    );
    expect(second.status).toBe(500);
    expect(second.data.error_code).toBe('SERVICE_ERROR');
    expect(second.data.message).not.toContain('constraint'); // no internal schema detail leaked
  });

  it('validation-style rejection (invalid service_type) returns 400 with the allowed-values message', async () => {
    const itemId = await registerTestItem(bo.accessToken, 5);
    const res = await api.post(
      '/inventory/service-supplies',
      { service_type: 'not_a_real_type', item_id: itemId, uses_per_item: 1 },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.message).toContain('service_type must be one of');
  });
});
