import { api, authHeader, loadSharedAccount, registerTestItem, TestAccount } from './helpers/test-client';

describe('Shop — public catalog, wishlist, cart, my orders', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('GET /shop/products is browsable with no auth required', async () => {
    const res = await api.get('/shop/products');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data.data)).toBe(true);
  });

  it('GET /shop/products supports category/search/price filters without erroring', async () => {
    const res = await api.get('/shop/products', { params: { category: 'consumables', min_price: '0', max_price: '99999' } });
    expect(res.status).toBe(200);
  });

  describe('wishlist', () => {
    it('supports the full add / get / remove lifecycle', async () => {
      const itemId = await registerTestItem(bo.accessToken, 5);

      const add = await api.post('/shop/wishlist', { item_id: itemId }, { headers: authHeader(po.accessToken) });
      expect(add.status).toBe(201);

      const list = await api.get('/shop/wishlist', { headers: authHeader(po.accessToken) });
      expect(list.data.data.some((w: any) => w.product?.item_id === itemId)).toBe(true);

      const remove = await api.delete(`/shop/wishlist/${itemId}`, { headers: authHeader(po.accessToken) });
      expect(remove.status).toBe(200);

      const listAfter = await api.get('/shop/wishlist', { headers: authHeader(po.accessToken) });
      expect(listAfter.data.data.some((w: any) => w.product?.item_id === itemId)).toBe(false);
    });

    it('rejects non-Pet-Owner roles from the wishlist', async () => {
      const res = await api.get('/shop/wishlist', { headers: authHeader(bo.accessToken) });
      expect(res.status).toBe(403);
    });
  });

  describe('cart', () => {
    it('supports get / add / update-quantity / remove', async () => {
      const itemId = await registerTestItem(bo.accessToken, 10);

      const add = await api.post('/shop/cart', { item_id: itemId, quantity: 1 }, { headers: authHeader(po.accessToken) });
      expect(add.status).toBe(201);

      const list = await api.get('/shop/cart', { headers: authHeader(po.accessToken) });
      expect(list.data.data.some((c: any) => c.item_id === itemId)).toBe(true);

      const update = await api.patch(`/shop/cart/${itemId}`, { quantity: 3 }, { headers: authHeader(po.accessToken) });
      expect(update.status).toBe(200);

      const listAfterUpdate = await api.get('/shop/cart', { headers: authHeader(po.accessToken) });
      const line = listAfterUpdate.data.data.find((c: any) => c.item_id === itemId);
      expect(line.quantity).toBe(3);

      const remove = await api.delete(`/shop/cart/${itemId}`, { headers: authHeader(po.accessToken) });
      expect(remove.status).toBe(200);

      const listAfterRemove = await api.get('/shop/cart', { headers: authHeader(po.accessToken) });
      expect(listAfterRemove.data.data.some((c: any) => c.item_id === itemId)).toBe(false);
    });
  });

  it('GET /shop/orders returns the Pet Owner\'s own order history', async () => {
    const res = await api.get('/shop/orders', { headers: authHeader(po.accessToken) });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data.data)).toBe(true);
  });
});
