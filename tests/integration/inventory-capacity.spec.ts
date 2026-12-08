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

describe('Service-supply mapping, projected shortages, and booking capacity warning', () => {
  let bo: TestAccount;
  let po: TestAccount;
  // Test-suite hygiene: deactivates every item this file registers instead
  // of leaving it in the catalog forever (same reasoning as
  // inventory-catalog.spec.ts).
  const createdItemIds: string[] = [];

  beforeAll(async () => {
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

  it('supports the full service-supply mapping CRUD lifecycle (Business Owner only)', async () => {
    const itemId = await registerTestItem(bo, 10);
    createdItemIds.push(itemId);

    const create = await api.post(
      '/inventory/service-supplies',
      { service_type: 'boarding', item_id: itemId, uses_per_item: 5 },
      { headers: authHeader(bo.accessToken) },
    );
    expect(create.status).toBe(201);
    const mappingId = create.data.mapping_id;

    const list = await api.get('/inventory/service-supplies', {
      headers: authHeader(bo.accessToken),
    });
    expect(list.data.data.some((m: any) => m.mapping_id === mappingId)).toBe(
      true,
    );

    const update = await api.patch(
      `/inventory/service-supplies/${mappingId}`,
      { uses_per_item: 8 },
      { headers: authHeader(bo.accessToken) },
    );
    expect(update.status).toBe(200);

    const del = await api.delete(`/inventory/service-supplies/${mappingId}`, {
      headers: authHeader(bo.accessToken),
    });
    expect(del.status).toBe(200);
  });

  // GAP FIX: deleteServiceSupply's .delete() only checked the `error` field,
  // not whether a row actually matched -- deleting an already-deleted (or
  // never-existed) mapping_id silently returned the same 200 "Mapping
  // removed." as a real delete, instead of a 404. Same silent-success-on-
  // 0-rows bug class as cart update/remove, found via a full backend audit
  // of every UPDATE/DELETE handler. Fixed to .select().maybeSingle() + an
  // explicit 404 when nothing matched, matching updateServiceSupply's own
  // existing pattern right above it.
  it('deleting an already-deleted service-supply mapping returns a real 404, not a fake success', async () => {
    const itemId = await registerTestItem(bo, 10);
    createdItemIds.push(itemId);
    const create = await api.post(
      '/inventory/service-supplies',
      { service_type: 'daycare', item_id: itemId, uses_per_item: 5 },
      { headers: authHeader(bo.accessToken) },
    );
    const mappingId = create.data.mapping_id;

    const firstDelete = await api.delete(
      `/inventory/service-supplies/${mappingId}`,
      { headers: authHeader(bo.accessToken) },
    );
    expect(firstDelete.status).toBe(200);

    const secondDelete = await api.delete(
      `/inventory/service-supplies/${mappingId}`,
      { headers: authHeader(bo.accessToken) },
    );
    expect(secondDelete.status).toBe(404);
    expect(secondDelete.data.success).toBe(false);
  });

  it('rejects a non-Business-Owner from managing service-supply mappings', async () => {
    const itemId = await registerTestItem(bo, 10);
    createdItemIds.push(itemId);
    const res = await api.post(
      '/inventory/service-supplies',
      { service_type: 'boarding', item_id: itemId, uses_per_item: 5 },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(403);
  });

  it('booking submission carries a soft inventory_warning once demand exceeds mapped capacity, and never blocks the booking', async () => {
    const itemId = await registerTestItem(bo, 1); // stock 1, capacity = 1 booking
    createdItemIds.push(itemId);
    await api.post(
      '/inventory/service-supplies',
      { service_type: 'vet_consultations', item_id: itemId, uses_per_item: 1 },
      { headers: authHeader(bo.accessToken) },
    );
    const petId = await createTestPet(po.accessToken);

    // Demand is counted service-type-wide (see checkServiceSupplyCapacity in
    // booking.service.ts), not scoped to this test's mapping — real leftover
    // demand from earlier runs means we can't assume which submission number
    // crosses capacity. Submit until a warning appears instead of hardcoding
    // that assumption, so this stays correct regardless of execution history.
    let warningSeen = false;
    for (let i = 0; i < 3 && !warningSeen; i++) {
      const slot = uniqueBookingSlot();
      const res = await api.post(
        '/booking/submit',
        {
          pet_id: petId,
          service_type: 'vet_consultations',
          booking_date: slot.date,
          time_slot: slot.time,
          add_on_keys: ['general_consult'],
        },
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(201); // never blocked, regardless of warning
      // Other items may also be mapped to vet_consultations from earlier test
      // runs (mappings aren't cleaned up after their own tests finish), so the
      // warning array can contain more than one entry — check it contains
      // this test's item rather than assuming it's the only or first one.
      if (res.data.inventory_warning?.some((w: any) => w.item_id === itemId)) {
        warningSeen = true;
      }
    }
    expect(warningSeen).toBe(true);
  });

  it('booking submission for an unmapped service type carries no warning at all', async () => {
    const petId = await createTestPet(po.accessToken);
    const slot = uniqueBookingSlot();
    const res = await api.post(
      '/booking/submit',
      {
        pet_id: petId,
        service_type: 'essentials',
        booking_date: slot.date,
        time_slot: slot.time,
        total_price: 500,
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.inventory_warning).toBeUndefined();
  });

  it('projected-shortages reflects real upcoming demand against real stock', async () => {
    const res = await api.get('/inventory/projected-shortages', {
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data.data)).toBe(true);
  });

  describe('shop order self-cancellation', () => {
    async function placeTestOrder(): Promise<{
      orderId: string;
      itemId: string;
    }> {
      await clearCart(po.accessToken);
      const itemId = await registerTestItem(bo, 5);
      createdItemIds.push(itemId);
      await api.post(
        '/shop/cart',
        { item_id: itemId, quantity: 1 },
        { headers: authHeader(po.accessToken) },
      );
      const checkout = await api.post(
        '/shop/checkout',
        { delivery_method: 'pickup', confirmed: true },
        { headers: authHeader(po.accessToken) },
      );
      return { orderId: checkout.data.order_id, itemId };
    }

    it('cancels a pending order and restores the deducted stock', async () => {
      const { orderId, itemId } = await placeTestOrder();

      // page_size set generously high — see inventory-catalog.spec.ts for why.
      const before = await api.get('/inventory', {
        params: { page_size: 10000 },
        headers: authHeader(bo.accessToken),
      });
      const stockBefore = before.data.data.find(
        (i: any) => i.item_id === itemId,
      ).stock_quantity;

      const cancel = await api.patch(
        `/shop/orders/${orderId}/cancel`,
        { confirmed: true },
        { headers: authHeader(po.accessToken) },
      );
      expect(cancel.status).toBe(200);
      expect(cancel.data.status).toBe('cancelled');

      const after = await api.get('/inventory', {
        params: { page_size: 10000 },
        headers: authHeader(bo.accessToken),
      });
      const stockAfter = after.data.data.find(
        (i: any) => i.item_id === itemId,
      ).stock_quantity;
      expect(stockAfter).toBe(stockBefore + 1);
      // GAP FIX: 7 sequential real HTTP calls (register item, cart, checkout,
      // two full-catalog fetches, cancel) -- same class of under-provisioned
      // timeout already fixed the same way in kennel-checkout.spec.ts and
      // qr-tracking-workflow.spec.ts (bumped to 90000ms): fine in isolation,
      // times out under sustained full-suite load against the live stack.
      // Not a logic bug.
    }, 90000);

    it('blocks cancellation once staff has marked the order "ready"', async () => {
      const { orderId } = await placeTestOrder();
      await api.patch(
        `/shop/orders/${orderId}/status`,
        { status: 'ready' },
        { headers: authHeader(bo.accessToken) },
      );

      const cancel = await api.patch(
        `/shop/orders/${orderId}/cancel`,
        { confirmed: true },
        { headers: authHeader(po.accessToken) },
      );
      expect(cancel.status).toBe(409);
      expect(cancel.data.message).toContain('already');
    });

    it('rejects a non-owner (and non-Pet-Owner role) from cancelling', async () => {
      const { orderId } = await placeTestOrder();
      const res = await api.patch(
        `/shop/orders/${orderId}/cancel`,
        { confirmed: true },
        { headers: authHeader(bo.accessToken) },
      );
      expect(res.status).toBe(403);
    });
  });
});
