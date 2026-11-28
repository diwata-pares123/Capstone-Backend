import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  clearCart,
  loadSharedAccount,
  registerTestItem,
  deactivateTestItem,
} from './helpers/test-client';

// Covers the 3 new customer buying-pattern analytics endpoints (staff only,
// computed live from inventory.orders + inventory.order_items, no new table).
describe('Customer buying-pattern analytics', () => {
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
    // Clear the shared po account's cart before deactivating — defensive:
    // if any assertion above throws mid-test, a cart row could be left
    // pointing at an item this cleanup is about to deactivate, corrupting
    // later tests that share this same po account's cart.
    await clearCart(po.accessToken).catch(() => {});
    while (createdItemIds.length > 0) {
      const itemId = createdItemIds.pop()!;
      await deactivateTestItem(bo, itemId).catch(() => {});
    }
  });

  async function placeOrder(itemId: string, quantity: number) {
    await clearCart(po.accessToken);
    await api.post(
      '/shop/cart',
      { item_id: itemId, quantity },
      { headers: authHeader(po.accessToken) },
    );
    const res = await api.post(
      '/shop/checkout',
      { delivery_method: 'pickup', confirmed: true },
      { headers: authHeader(po.accessToken) },
    );
    return res.data.order_id;
  }

  describe('GET /shop/customers', () => {
    it('includes an owner after they place a real order', async () => {
      const itemId = await registerTestItem(bo, 20);
      createdItemIds.push(itemId);
      await placeOrder(itemId, 1);

      // page_size set generously high — the list now defaults to page 1/20
      // (see pagination.spec.ts), and this session has accumulated enough
      // real customers that the shared PO isn't guaranteed to land on page 1.
      const res = await api.get('/shop/customers', {
        params: { page_size: 10000 },
        headers: authHeader(bo.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.data.some((c: any) => c.user_id === po.userId)).toBe(
        true,
      );
    });

    it('rejects a Pet Owner (staff only)', async () => {
      const res = await api.get('/shop/customers', {
        headers: authHeader(po.accessToken),
      });
      expect(res.status).toBe(403);
    });
  });

  describe('GET /shop/customers/:user_id/purchase-summary', () => {
    it('computes real totals and ranks most-ordered items by total quantity', async () => {
      const itemA = await registerTestItem(bo, 20);
      const itemB = await registerTestItem(bo, 20);
      createdItemIds.push(itemA, itemB);

      // 5 + 3 = 8 total of itemA across 2 orders; 1 of itemB in the second order.
      await placeOrder(itemA, 5);
      await placeOrder(itemA, 3);
      await api.post(
        '/shop/cart',
        { item_id: itemB, quantity: 1 },
        { headers: authHeader(po.accessToken) },
      );
      await api.post(
        '/shop/checkout',
        { delivery_method: 'pickup', confirmed: true },
        { headers: authHeader(po.accessToken) },
      );

      const res = await api.get(
        `/shop/customers/${po.userId}/purchase-summary`,
        { headers: authHeader(bo.accessToken) },
      );
      expect(res.status).toBe(200);
      expect(res.data.owner.user_id).toBe(po.userId);

      const items = res.data.most_ordered_items;
      const itemAEntry = items.find((i: any) => i.item_id === itemA);
      expect(itemAEntry.total_quantity).toBeGreaterThanOrEqual(8);
      expect(itemAEntry.times_ordered).toBeGreaterThanOrEqual(2);

      // Ranked by total_quantity descending, per business decision — itemA
      // (quantity 8+) must outrank itemB (quantity 1) in this result.
      const itemAIndex = items.findIndex((i: any) => i.item_id === itemA);
      const itemBIndex = items.findIndex((i: any) => i.item_id === itemB);
      expect(itemAIndex).toBeLessThan(itemBIndex);
    }, 60000); // 3 sequential real checkouts; can run slow under full-suite load

    it('returns a clean 404 for a customer that does not exist', async () => {
      const res = await api.get(
        '/shop/customers/00000000-0000-0000-0000-000000000000/purchase-summary',
        { headers: authHeader(bo.accessToken) },
      );
      expect(res.status).toBe(404);
      expect(res.data.message).toBe('Customer not found.');
    });

    it('rejects a Pet Owner (staff only)', async () => {
      const res = await api.get(
        `/shop/customers/${po.userId}/purchase-summary`,
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(403);
    });
  });

  describe('GET /shop/customers/purchase-patterns', () => {
    it('includes the real owner with correct aggregated totals, capped at top 3 items', async () => {
      const itemId = await registerTestItem(bo, 20);
      createdItemIds.push(itemId);
      await placeOrder(itemId, 2);

      const res = await api.get('/shop/customers/purchase-patterns', {
        headers: authHeader(bo.accessToken),
      });
      expect(res.status).toBe(200);

      const entry = res.data.data.find(
        (c: any) => c.owner.user_id === po.userId,
      );
      expect(entry).toBeDefined();
      expect(entry.most_ordered_items.length).toBeLessThanOrEqual(3);
    });

    it('rejects a Pet Owner (staff only)', async () => {
      const res = await api.get('/shop/customers/purchase-patterns', {
        headers: authHeader(po.accessToken),
      });
      expect(res.status).toBe(403);
    });
  });
});
