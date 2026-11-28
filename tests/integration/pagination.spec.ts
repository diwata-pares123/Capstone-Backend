import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  clearCart,
  createTestPet,
  loadSharedAccount,
  registerTestItem,
  deactivateTestItem,
  uniqueBookingSlot,
} from './helpers/test-client';

// Covers the new pagination default (page 1, page_size 20) across the 7
// endpoints scoped for it: catalog (staff + public), staff booking list,
// my-bookings, shop orders, my-pets, customer list. Cart/wishlist/
// service-supplies deliberately excluded, per business decision.
describe('Pagination', () => {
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
    // Clear the shared po account's cart before deactivating — the
    // unbounded-cart test below adds an item without ever checking out,
    // which would otherwise leave a cart row pointing at an item this
    // cleanup is about to deactivate, corrupting later tests that share
    // this same po account's cart.
    await clearCart(po.accessToken).catch(() => {});
    while (createdItemIds.length > 0) {
      const itemId = createdItemIds.pop()!;
      await deactivateTestItem(bo, itemId).catch(() => {});
    }
  });

  describe('GET /inventory (staff catalog)', () => {
    it('defaults to page 1, page_size 20 with no params', async () => {
      const res = await api.get('/inventory', {
        headers: authHeader(bo.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.data.length).toBeLessThanOrEqual(20);
      expect(res.data.pagination).toEqual({
        page: 1,
        page_size: 20,
        total: expect.any(Number),
        total_pages: expect.any(Number),
      });
    });

    it('returns a genuinely different slice on page 2 with a small page_size', async () => {
      const page1 = await api.get('/inventory', {
        params: { page: 1, page_size: 3 },
        headers: authHeader(bo.accessToken),
      });
      const page2 = await api.get('/inventory', {
        params: { page: 2, page_size: 3 },
        headers: authHeader(bo.accessToken),
      });
      expect(page1.data.data.length).toBe(3);
      expect(page2.data.data.length).toBe(3);
      const page1Ids = page1.data.data.map((i: any) => i.item_id);
      const page2Ids = page2.data.data.map((i: any) => i.item_id);
      expect(page1Ids.some((id: string) => page2Ids.includes(id))).toBe(false);
    });
  });

  describe('GET /shop/products (public catalog)', () => {
    it('is paginated with no auth required', async () => {
      const res = await api.get('/shop/products', { params: { page_size: 5 } });
      expect(res.status).toBe(200);
      expect(res.data.data.length).toBeLessThanOrEqual(5);
      expect(res.data.pagination.page_size).toBe(5);
    });
  });

  describe('GET /booking/manage/list (staff)', () => {
    it('is paginated, and total_bookings reflects the grand total, not just the page', async () => {
      const res = await api.get('/booking/manage/list', {
        params: { page_size: 2 },
        headers: authHeader(bo.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.bookings.length).toBeLessThanOrEqual(2);
      expect(res.data.total_bookings).toBe(res.data.pagination.total);
      expect(res.data.total_bookings).toBeGreaterThanOrEqual(
        res.data.bookings.length,
      );
    });
  });

  describe('GET /booking/my-bookings', () => {
    it('is paginated for the calling Pet Owner', async () => {
      const petId = await createTestPet(po.accessToken);
      const slot = uniqueBookingSlot();
      await api.post(
        '/booking/submit',
        {
          pet_id: petId,
          service_type: 'daycare',
          booking_date: slot.date,
          time_slot: slot.time,
          total_price: 500,
        },
        { headers: authHeader(po.accessToken) },
      );

      const res = await api.get('/booking/my-bookings', {
        params: { page_size: 5 },
        headers: authHeader(po.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.data.length).toBeLessThanOrEqual(5);
      expect(res.data.pagination.page_size).toBe(5);
    });
  });

  describe('GET /shop/orders', () => {
    it('is paginated for the calling Pet Owner', async () => {
      const itemId = await registerTestItem(bo, 5);
      createdItemIds.push(itemId);
      await api.post(
        '/shop/cart',
        { item_id: itemId, quantity: 1 },
        { headers: authHeader(po.accessToken) },
      );
      await api.post(
        '/shop/checkout',
        { delivery_method: 'pickup', confirmed: true },
        { headers: authHeader(po.accessToken) },
      );

      const res = await api.get('/shop/orders', {
        params: { page_size: 5 },
        headers: authHeader(po.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.data.length).toBeLessThanOrEqual(5);
      expect(res.data.pagination).toBeDefined();
    });
  });

  describe('GET /qr-tracking/core/pets', () => {
    it('is paginated for the calling Pet Owner', async () => {
      await createTestPet(po.accessToken);
      const res = await api.get('/qr-tracking/core/pets', {
        params: { page_size: 5 },
        headers: authHeader(po.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.data.length).toBeLessThanOrEqual(5);
      expect(res.data.pagination.page_size).toBe(5);
    });
  });

  describe('GET /shop/customers', () => {
    it('is paginated, aggregated in memory (derived list, not a direct table query)', async () => {
      const res = await api.get('/shop/customers', {
        params: { page_size: 5 },
        headers: authHeader(bo.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.data.length).toBeLessThanOrEqual(5);
      expect(res.data.pagination.page_size).toBe(5);
    });
  });

  describe('Endpoints deliberately excluded from pagination', () => {
    it('cart still returns everything unbounded (inherently small, per-user)', async () => {
      const itemId = await registerTestItem(bo, 5);
      createdItemIds.push(itemId);
      await api.post(
        '/shop/cart',
        { item_id: itemId, quantity: 1 },
        { headers: authHeader(po.accessToken) },
      );
      const res = await api.get('/shop/cart', {
        headers: authHeader(po.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.pagination).toBeUndefined();
    });
  });
});
