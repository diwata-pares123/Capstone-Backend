import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  clearCart,
  loadSharedAccount,
  registerTestItem,
  deactivateTestItem,
} from './helpers/test-client';

describe('Shop — public catalog, wishlist, cart, my orders', () => {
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

  it('GET /shop/products is browsable with no auth required', async () => {
    const res = await api.get('/shop/products');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data.data)).toBe(true);
  });

  it('GET /shop/products supports category/search/price filters without erroring', async () => {
    const res = await api.get('/shop/products', {
      params: { category: 'consumables', min_price: '0', max_price: '99999' },
    });
    expect(res.status).toBe(200);
  });

  describe('wishlist', () => {
    it('supports the full add / get / remove lifecycle', async () => {
      const itemId = await registerTestItem(bo, 5);
      createdItemIds.push(itemId);

      const add = await api.post(
        '/shop/wishlist',
        { item_id: itemId },
        { headers: authHeader(po.accessToken) },
      );
      expect(add.status).toBe(201);

      const list = await api.get('/shop/wishlist', {
        headers: authHeader(po.accessToken),
      });
      expect(
        list.data.data.some((w: any) => w.product?.item_id === itemId),
      ).toBe(true);

      const remove = await api.delete(`/shop/wishlist/${itemId}`, {
        headers: authHeader(po.accessToken),
      });
      expect(remove.status).toBe(200);

      const listAfter = await api.get('/shop/wishlist', {
        headers: authHeader(po.accessToken),
      });
      expect(
        listAfter.data.data.some((w: any) => w.product?.item_id === itemId),
      ).toBe(false);
      // GAP FIX: registerTestItem + 4 chained real HTTP calls timed out for
      // real in CI as the shared catalog has grown past 400+ items -- same
      // under-provisioned-timeout class already fixed this same way in
      // kennel-checkout.spec.ts/inventory-catalog.spec.ts.
    }, 90000);

    it('rejects non-Pet-Owner roles from the wishlist', async () => {
      const res = await api.get('/shop/wishlist', {
        headers: authHeader(bo.accessToken),
      });
      expect(res.status).toBe(403);
    });
  });

  describe('cart', () => {
    it('supports get / add / update-quantity / remove', async () => {
      const itemId = await registerTestItem(bo, 10);
      createdItemIds.push(itemId);

      const add = await api.post(
        '/shop/cart',
        { item_id: itemId, quantity: 1 },
        { headers: authHeader(po.accessToken) },
      );
      expect(add.status).toBe(201);

      const list = await api.get('/shop/cart', {
        headers: authHeader(po.accessToken),
      });
      const cartLine = list.data.data.find((c: any) => c.item_id === itemId);
      expect(cartLine).toBeDefined();

      // GAP FIX (found live): PATCH/DELETE /shop/cart/:item_id's path param
      // is, underneath, wired straight through to cart_items.cart_item_id
      // (confirmed in inventory-service.service.ts's updateCartItem/
      // removeFromCart) — not the product's own item_id, despite the
      // route's param name. Using itemId here always 404'd silently.
      const update = await api.patch(
        `/shop/cart/${cartLine.cart_item_id}`,
        { quantity: 3 },
        { headers: authHeader(po.accessToken) },
      );
      expect(update.status).toBe(200);

      const listAfterUpdate = await api.get('/shop/cart', {
        headers: authHeader(po.accessToken),
      });
      const line = listAfterUpdate.data.data.find(
        (c: any) => c.item_id === itemId,
      );
      expect(line.quantity).toBe(3);

      const remove = await api.delete(`/shop/cart/${cartLine.cart_item_id}`, {
        headers: authHeader(po.accessToken),
      });
      expect(remove.status).toBe(200);

      const listAfterRemove = await api.get('/shop/cart', {
        headers: authHeader(po.accessToken),
      });
      expect(
        listAfterRemove.data.data.some((c: any) => c.item_id === itemId),
      ).toBe(false);
    });
  });

  it("GET /shop/orders returns the Pet Owner's own order history", async () => {
    const res = await api.get('/shop/orders', {
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data.data)).toBe(true);
  });
});
