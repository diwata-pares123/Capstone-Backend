import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  clearCart,
  loadSharedAccount,
  registerTestItem,
  deactivateTestItem,
} from './helpers/test-client';

// GAP FIX, 2026-12-01: PATCH /shop/orders/:order_id/status existed with
// zero real Frontend caller -- staff had no way to even see the order list
// (GET /shop/orders is Pet-Owner-only, their own history) let alone update
// it. GET /shop/orders/all + delivery_notes are the fix: a staff order
// list, and a manually-recordable delivery reference (distinct from
// inventory.delivery_slips, which is supplier restocking, not customer
// shop orders).
describe('Shop order fulfillment -- staff order list, status, and delivery notes', () => {
  let bo: TestAccount;
  let po: TestAccount;
  const createdItemIds: string[] = [];

  beforeAll(() => {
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

  async function createTestOrder(): Promise<string> {
    const itemId = await registerTestItem(bo, 10);
    createdItemIds.push(itemId);
    await api.post('/shop/cart', { item_id: itemId, quantity: 1 }, { headers: authHeader(po.accessToken) });
    const checkout = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup', confirmed: true },
      { headers: authHeader(po.accessToken) },
    );
    return checkout.data.order_id;
  }

  it('GET /shop/orders/all rejects a Pet Owner (staff only)', async () => {
    const res = await api.get('/shop/orders/all', { headers: authHeader(po.accessToken) });
    expect(res.status).toBe(403);
  });

  it('staff sees the order with the owner name resolved, and can update status + delivery notes together', async () => {
    const orderId = await createTestOrder();

    const list = await api.get('/shop/orders/all', {
      params: { page_size: 500 },
      headers: authHeader(bo.accessToken),
    });
    expect(list.status).toBe(200);
    const found = list.data.data.find((o: any) => o.order_id === orderId);
    expect(found).toBeTruthy();
    expect(found.owner_name).toBeTruthy();
    expect(found.items.length).toBeGreaterThan(0);

    const update = await api.patch(
      `/shop/orders/${orderId}/status`,
      { status: 'ready', delivery_notes: 'Lalamove, rider Juan, ref #4821' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(update.status).toBe(200);
    expect(update.data.status).toBe('ready');
    expect(update.data.delivery_notes).toBe('Lalamove, rider Juan, ref #4821');

    // The Pet Owner's own order history reflects both.
    const mine = await api.get('/shop/orders', {
      params: { page_size: 50 },
      headers: authHeader(po.accessToken),
    });
    const mineOrder = mine.data.data.find((o: any) => o.order_id === orderId);
    expect(mineOrder.status).toBe('ready');
    expect(mineOrder.delivery_notes).toBe('Lalamove, rider Juan, ref #4821');
  }, 30000);

  it('a status-only update does not blank out a previously-recorded delivery note', async () => {
    const orderId = await createTestOrder();

    await api.patch(
      `/shop/orders/${orderId}/status`,
      { status: 'confirmed', delivery_notes: 'Grab Express, ref #9910' },
      { headers: authHeader(bo.accessToken) },
    );

    const statusOnly = await api.patch(
      `/shop/orders/${orderId}/status`,
      { status: 'completed' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(statusOnly.status).toBe(200);
    expect(statusOnly.data.status).toBe('completed');
    expect(statusOnly.data.delivery_notes).toBe('Grab Express, ref #9910');
  }, 30000);
});
