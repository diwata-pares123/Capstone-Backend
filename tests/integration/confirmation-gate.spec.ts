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

// Covers libs/common/src/confirmation/ (ConfirmationGuard + @RequiresConfirmation)
// across all three gated endpoints: shop checkout, booking cancel, and
// processPayment. Each must reject without "confirmed": true and proceed with it.
describe('Confirmation-required gate', () => {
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
    // Clear the shared po account's cart before deactivating — "is rejected
    // without confirmed: true" adds an item to cart and its checkout is
    // deliberately rejected, which would otherwise leave a cart row pointing
    // at an item this cleanup is about to deactivate, corrupting later tests
    // that share this same po account's cart.
    await clearCart(po.accessToken).catch(() => {});
    while (createdItemIds.length > 0) {
      const itemId = createdItemIds.pop()!;
      await deactivateTestItem(bo, itemId).catch(() => {});
    }
  });

  describe('shop checkout', () => {
    it('is rejected without confirmed: true', async () => {
      await clearCart(po.accessToken);
      const itemId = await registerTestItem(bo, 5);
      createdItemIds.push(itemId);
      await api.post(
        '/shop/cart',
        { item_id: itemId, quantity: 1 },
        { headers: authHeader(po.accessToken) },
      );

      const res = await api.post(
        '/shop/checkout',
        { delivery_method: 'pickup' },
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(400);
      expect(res.data.error_code).toBe('CONFIRMATION_REQUIRED');
    });

    it('proceeds with confirmed: true', async () => {
      await clearCart(po.accessToken);
      const itemId = await registerTestItem(bo, 5);
      createdItemIds.push(itemId);
      await api.post(
        '/shop/cart',
        { item_id: itemId, quantity: 1 },
        { headers: authHeader(po.accessToken) },
      );

      const res = await api.post(
        '/shop/checkout',
        { delivery_method: 'pickup', confirmed: true },
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(201);
      expect(res.data.success).toBe(true);
    });
  });

  describe('booking cancel', () => {
    async function submitTestBooking(): Promise<string> {
      const petId = await createTestPet(po.accessToken);
      const slot = uniqueBookingSlot();
      const res = await api.post(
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
      return res.data.booking_id;
    }

    it('is rejected without confirmed: true', async () => {
      const bookingId = await submitTestBooking();
      const res = await api.patch(
        `/booking/manage/${bookingId}/cancel`,
        {},
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(400);
      expect(res.data.error_code).toBe('CONFIRMATION_REQUIRED');
    });

    it('proceeds with confirmed: true', async () => {
      const bookingId = await submitTestBooking();
      const res = await api.patch(
        `/booking/manage/${bookingId}/cancel`,
        { confirmed: true },
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(200);
      expect(res.data.status).toBe('Cancelled');
    });
  });

  describe('processPayment', () => {
    async function createPaidBill(): Promise<string> {
      const petId = await createTestPet(po.accessToken);
      const slot = uniqueBookingSlot();
      const submit = await api.post(
        '/booking/submit',
        {
          pet_id: petId,
          service_type: 'grooming',
          booking_date: slot.date,
          time_slot: slot.time,
          size: 'Dog Small (7kg & Below)',
          type_option: 'Bath & Blow-Dry / Full Shave Only',
        },
        { headers: authHeader(po.accessToken) },
      );
      const confirm = await api.patch(
        `/booking/manage/${submit.data.booking_id}/confirm`,
        {},
        { headers: authHeader(bo.accessToken) },
      );
      return confirm.data.service_request_id;
    }

    it('is rejected without confirmed: true', async () => {
      const serviceRequestId = await createPaidBill();
      const res = await api.patch(
        `/billing/pay/${serviceRequestId}`,
        { payment_method: 'cash', amount_tendered: 0 },
        { headers: authHeader(bo.accessToken) },
      );
      expect(res.status).toBe(400);
      expect(res.data.error_code).toBe('CONFIRMATION_REQUIRED');
    });

    it('is rejected with confirmed: false', async () => {
      const serviceRequestId = await createPaidBill();
      const res = await api.patch(
        `/billing/pay/${serviceRequestId}`,
        { payment_method: 'cash', amount_tendered: 0, confirmed: false },
        { headers: authHeader(bo.accessToken) },
      );
      expect(res.status).toBe(400);
      expect(res.data.error_code).toBe('CONFIRMATION_REQUIRED');
    });

    it('proceeds with confirmed: true and actually completes payment', async () => {
      const serviceRequestId = await createPaidBill();
      const res = await api.patch(
        `/billing/pay/${serviceRequestId}`,
        { payment_method: 'cash', amount_tendered: 0, confirmed: true },
        { headers: authHeader(bo.accessToken) },
      );
      expect(res.status).toBe(200);
      expect(res.data.payment_status).toBe('Paid');
      expect(res.data.itil_status).toBe('Closed');
    });
  });
});
