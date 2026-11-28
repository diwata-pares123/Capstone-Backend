import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  loadSharedAccount,
  deactivateTestItem,
} from './helpers/test-client';

// Covers the new in-memory, TTL-only caching on GET /shop/products (see
// apps/api/src/api.module.ts and shop.controller.ts) — the only cached
// endpoint in the codebase, per business decision.
//
// Only the "serves cached data within the window" behavior is tested here.
// A test proving the cache expires after the full 60s TTL is deliberately
// not included — that would just be re-verifying cache-manager/Keyv's own
// battle-tested expiry mechanism (already manually confirmed live: a fresh
// item became visible ~50-60s after registration), not code this project
// owns.
describe('Public catalog caching', () => {
  let bo: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
  });

  it('serves a cached (stale) result for the same filter within the TTL window, even after real underlying data changes', async () => {
    const searchTerm = `CacheTest-${Date.now()}`;

    // Populates the cache for this exact query string — the item doesn't
    // exist yet, so this is correctly empty.
    const before = await api.get('/shop/products', {
      params: { search: searchTerm },
    });
    expect(before.status).toBe(200);
    expect(before.data.pagination.total).toBe(0);

    // Real, immediate write — the item now genuinely exists and matches.
    const barcode = `cache-test-${Date.now()}`;
    const register = await api.post(
      '/inventory',
      {
        barcode,
        item_name: `${searchTerm} Item`,
        category: 'consumables',
        stock_quantity: 5,
        unit_price: 10,
        confirm_password: bo.password,
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(register.status).toBe(201);

    // Same exact query string, queried again immediately — if this were
    // hitting the database fresh, it would now show total: 1. Getting 0
    // back proves the response came from the cache, not a live query.
    const after = await api.get('/shop/products', {
      params: { search: searchTerm },
    });
    expect(after.status).toBe(200);
    expect(after.data.pagination.total).toBe(0);

    // Test-suite hygiene: deactivates the registered item instead of
    // leaving it in the catalog forever (same reasoning as
    // inventory-catalog.spec.ts).
    await deactivateTestItem(bo, register.data.item_id);
  });

  it('gives each distinct query string its own cache entry, not one shared global cache', async () => {
    // Real catalog has 400+ items from this session's testing — page 1 and
    // page 2 are genuinely different data. If both query strings shared one
    // cache entry (keyed wrong, e.g. ignoring the query string), page 2
    // would incorrectly come back identical to page 1.
    const page1 = await api.get('/shop/products', {
      params: { page: 1, page_size: 5 },
    });
    const page2 = await api.get('/shop/products', {
      params: { page: 2, page_size: 5 },
    });
    expect(page1.status).toBe(200);
    expect(page2.status).toBe(200);
    const page1Ids = page1.data.data.map((i: any) => i.item_id);
    const page2Ids = page2.data.data.map((i: any) => i.item_id);
    expect(page1Ids.some((id: string) => page2Ids.includes(id))).toBe(false);
  });
});
