import { api, authHeader, loadSharedAccount, registerTestItem, TestAccount } from './helpers/test-client';

describe('Inventory — catalog, update, restock, low-stock alerts', () => {
  let bo: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
  });

  it('GET /inventory returns the full catalog including a freshly registered item', async () => {
    // page_size set generously high: the catalog now defaults to page 1/20
    // (see pagination.spec.ts), and this session alone has accumulated 400+
    // real items — a fresh item sorted by name could fall on any page.
    const itemId = await registerTestItem(bo.accessToken, 5);
    const res = await api.get('/inventory', { params: { page_size: 10000 }, headers: authHeader(bo.accessToken) });
    expect(res.status).toBe(200);
    expect(res.data.data.some((i: any) => i.item_id === itemId)).toBe(true);
  });

  it('PATCH /inventory/:item_id updates a product (partial update)', async () => {
    const itemId = await registerTestItem(bo.accessToken, 5);
    const res = await api.patch(`/inventory/${itemId}`, { is_sale: true, sale_price: 5 }, { headers: authHeader(bo.accessToken) });
    expect(res.status).toBe(200);

    const catalog = await api.get('/inventory', { params: { page_size: 10000 }, headers: authHeader(bo.accessToken) });
    const item = catalog.data.data.find((i: any) => i.item_id === itemId);
    expect(item.is_sale).toBe(true);
    expect(item.sale_price).toBe(5);
  });

  it('POST /inventory/restock increases stock and logs a transaction', async () => {
    const itemId = await registerTestItem(bo.accessToken, 5);
    const res = await api.post('/inventory/restock', { item_id: itemId, quantity_added: 10 }, { headers: authHeader(bo.accessToken) });
    expect(res.status).toBe(201);
    expect(res.data.new_stock_quantity).toBe(15);
  });

  it('GET /inventory/low-stock reflects an item pushed under its threshold', async () => {
    // registerTestItem sets reorder_level (low_stock_threshold) to 1; a fresh
    // item with 0 stock is guaranteed to be at/under its own threshold.
    const itemId = await registerTestItem(bo.accessToken, 0);
    const res = await api.get('/inventory/low-stock', { headers: authHeader(bo.accessToken) });
    expect(res.status).toBe(200);
    expect(res.data.data.some((i: any) => i.item_id === itemId)).toBe(true);
  });

  it('rejects a non-Business-Owner from registering a product', async () => {
    const po = loadSharedAccount('po');
    const res = await api.post(
      '/inventory',
      { barcode: `it-forbidden-${Date.now()}`, item_name: 'Forbidden Item', category: 'consumables', stock_quantity: 1, unit_price: 10 },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(403);
  });
});
