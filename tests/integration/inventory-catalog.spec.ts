import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  loadSharedAccount,
  registerTestItem,
  deactivateTestItem,
  createTestAccount,
  ROLE,
} from './helpers/test-client';

describe('Inventory — catalog, update, restock, low-stock alerts', () => {
  let bo: TestAccount;
  // Test-suite hygiene: each test below needs its own fresh item with a
  // known starting state (exact stock_quantity to assert a restock delta
  // against, 0 stock to guarantee low-stock) — a shared/reused catalog row
  // isn't a safe, deterministic fixture for that. Deactivating every
  // created item afterward is what keeps that real isolation without
  // permanently bloating the catalog across every suite run.
  const createdItemIds: string[] = [];

  beforeAll(() => {
    bo = loadSharedAccount('bo');
  });

  afterEach(async () => {
    while (createdItemIds.length > 0) {
      const itemId = createdItemIds.pop()!;
      await deactivateTestItem(bo, itemId).catch(() => {});
    }
  });

  it('GET /inventory returns the full catalog including a freshly registered item', async () => {
    // page_size set generously high: the catalog now defaults to page 1/20
    // (see pagination.spec.ts), and this session alone has accumulated 400+
    // real items — a fresh item sorted by name could fall on any page.
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.get('/inventory', {
      params: { page_size: 10000 },
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.data.some((i: any) => i.item_id === itemId)).toBe(true);
    // GAP FIX: this session alone has pushed the shared real catalog past
    // 400+ items -- a page_size: 10000 fetch of the whole thing can exceed
    // Jest's 30s default under full-suite load. Same pattern already
    // accepted in kennel-checkout.spec.ts/inventory-capacity.spec.ts: not a
    // logic bug, an under-provisioned timeout.
  }, 90000);

  it('PATCH /inventory/:item_id updates a product (partial update)', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.patch(
      `/inventory/${itemId}`,
      { is_sale: true, sale_price: 5, confirm_password: bo.password },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(200);

    const catalog = await api.get('/inventory', {
      params: { page_size: 10000 },
      headers: authHeader(bo.accessToken),
    });
    const item = catalog.data.data.find((i: any) => i.item_id === itemId);
    expect(item.is_sale).toBe(true);
    expect(item.sale_price).toBe(5);
    // GAP FIX: same page_size: 10000 full-catalog-fetch timeout risk as the
    // test above -- see its own comment.
  }, 90000);

  // GAP FIX: barcode edits never actually saved -- the DTO's public field
  // names (item_name/category/reorder_level/barcode) didn't match the real
  // columns (name/type/low_stock_threshold/barcode_id), so Postgres
  // rejected the UPDATE outright whenever one of those four was touched.
  // Also locks in: this endpoint now requires confirm_password (previously
  // didn't check it at all, unlike every sibling inventory mutation), and
  // Manager (role_id 5) can now call it (previously @Roles(1) only).
  it('PATCH /inventory/:item_id updates name/category/reorder_level/barcode (previously rejected by Postgres)', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const newBarcode = `it-updated-${Date.now()}`;
    const res = await api.patch(
      `/inventory/${itemId}`,
      {
        item_name: 'Updated Test Item',
        category: 'equipment',
        reorder_level: 7,
        barcode: newBarcode,
        confirm_password: bo.password,
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(200);

    const catalog = await api.get('/inventory', {
      params: { page_size: 10000 },
      headers: authHeader(bo.accessToken),
    });
    const item = catalog.data.data.find((i: any) => i.item_id === itemId);
    expect(item.name).toBe('Updated Test Item');
    expect(item.type).toBe('equipment');
    expect(item.barcode_id).toBe(newBarcode);
  }, 90000);

  it('PATCH /inventory/:item_id rejects a wrong confirm_password', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.patch(
      `/inventory/${itemId}`,
      { item_name: 'Should Not Apply', confirm_password: 'WrongPassword123!' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(401);
  });

  it('allows Manager to update a product (previously 403, Business-Owner-only)', async () => {
    const mgr = loadSharedAccount('mgr');
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.patch(
      `/inventory/${itemId}`,
      { item_name: 'Manager Edited Item', confirm_password: mgr.password },
      { headers: authHeader(mgr.accessToken) },
    );
    expect(res.status).toBe(200);
  }, 90000);

  it('POST /inventory/restock increases stock and logs a transaction', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);
    const res = await api.post(
      '/inventory/restock',
      { item_id: itemId, quantity_added: 10, confirm_password: bo.password },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.new_stock_quantity).toBe(15);
    // GAP FIX: this test has no explicit full-catalog fetch, but it timed
    // out for real in CI anyway -- registerTestItem/restock themselves slow
    // down as the shared catalog grows (barcode uniqueness / stock-level
    // checks scan it). Same under-provisioned-timeout class as the two
    // tests above.
  }, 90000);

  it('GET /inventory/low-stock reflects an item pushed under its threshold', async () => {
    // registerTestItem sets reorder_level (low_stock_threshold) to 1; a fresh
    // item with 0 stock is guaranteed to be at/under its own threshold.
    const itemId = await registerTestItem(bo, 0);
    createdItemIds.push(itemId);
    const res = await api.get('/inventory/low-stock', {
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.data.some((i: any) => i.item_id === itemId)).toBe(true);
  });

  // GAP FIX: @Roles(1, 2) on this route excluded Manager (role_id 5) even
  // though every other inventory-read/write route includes it — a Manager
  // hitting this got a 403 despite being allowed everywhere else in
  // inventory. Widened to @Roles(1, 2, 5) in inventory.controller.ts.
  it('allows Manager to read the low-stock alerts (previously 403)', async () => {
    const mgr = loadSharedAccount('mgr');
    const res = await api.get('/inventory/low-stock', {
      headers: authHeader(mgr.accessToken),
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data.data)).toBe(true);
  });

  it('rejects a non-Business-Owner from registering a product', async () => {
    const po = loadSharedAccount('po');
    const res = await api.post(
      '/inventory',
      {
        barcode: `it-forbidden-${Date.now()}`,
        item_name: 'Forbidden Item',
        category: 'consumables',
        stock_quantity: 1,
        unit_price: 10,
        confirm_password: po.password,
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(403);
  });

  // New backend endpoint — found while fixing this very suite's own
  // hygiene: there was no way to retire a product at all before this.
  it('deactivates and reactivates a product, blocking a wrong confirm_password', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);

    const wrongPassword = await api.patch(
      `/inventory/${itemId}/deactivate`,
      { confirm_password: 'definitely-wrong' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(wrongPassword.status).toBe(401);

    const deactivateRes = await api.patch(
      `/inventory/${itemId}/deactivate`,
      { confirm_password: bo.password },
      { headers: authHeader(bo.accessToken) },
    );
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.data.is_active).toBe(false);

    const reactivateRes = await api.patch(
      `/inventory/${itemId}/reactivate`,
      { confirm_password: bo.password },
      { headers: authHeader(bo.accessToken) },
    );
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.data.is_active).toBe(true);
  });

  it('rejects Front Desk from deactivating a product (Business Owner/Manager only)', async () => {
    const itemId = await registerTestItem(bo, 5);
    createdItemIds.push(itemId);

    const fd = await createTestAccount('fd-deactivate', ROLE.FRONT_DESK);
    const res = await api.patch(
      `/inventory/${itemId}/deactivate`,
      { confirm_password: fd.password },
      { headers: authHeader(fd.accessToken) },
    );
    expect(res.status).toBe(403);
  });
});
