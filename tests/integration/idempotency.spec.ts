import { api, authHeader, clearCart, loadSharedAccount, registerTestItem, TestAccount } from './helpers/test-client';

// Covers apps/api/src/interceptors/idempotency.interceptor.ts — replaying the
// same Idempotency-Key on a mutating request must return the original cached
// result instead of re-running the handler.
describe('Idempotency keys', () => {
  let po: TestAccount;
  let itemId: string;

  beforeAll(async () => {
    const bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
    itemId = await registerTestItem(bo.accessToken, 5);
  });

  it('replaying the same Idempotency-Key on checkout returns the original order, not a re-run', async () => {
    await clearCart(po.accessToken);
    await api.post('/shop/cart', { item_id: itemId, quantity: 1 }, { headers: authHeader(po.accessToken) });

    const key = `it-idem-${Date.now()}`;
    const first = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup', confirmed: true },
      { headers: { ...authHeader(po.accessToken), 'Idempotency-Key': key } },
    );
    expect(first.status).toBe(201);
    expect(first.data.success).toBe(true);
    const orderId = first.data.order_id;

    // Cart is now empty. A genuine re-run of checkout would fail with "Cart is
    // empty." — getting the exact same order_id back instead proves the
    // cached response was returned, not that the handler executed again.
    const second = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup', confirmed: true },
      { headers: { ...authHeader(po.accessToken), 'Idempotency-Key': key } },
    );
    expect(second.data.order_id).toBe(orderId);
  });

  it('a different Idempotency-Key is treated as a genuinely new request', async () => {
    await clearCart(po.accessToken);
    await api.post('/shop/cart', { item_id: itemId, quantity: 1 }, { headers: authHeader(po.accessToken) });

    const firstKey = `it-idem-${Date.now()}-a`;
    const first = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup', confirmed: true },
      { headers: { ...authHeader(po.accessToken), 'Idempotency-Key': firstKey } },
    );
    expect(first.status).toBe(201);

    // Cart is empty now — a genuinely new key must re-run the handler and hit
    // the real "Cart is empty." rejection, proving it wasn't just replayed.
    const secondKey = `it-idem-${Date.now()}-b`;
    const second = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup', confirmed: true },
      { headers: { ...authHeader(po.accessToken), 'Idempotency-Key': secondKey } },
    );
    expect(second.status).toBe(400);
    expect(second.data.message).toBe('Cart is empty.');
  });
});
