import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  deactivateTestItem,
  uniqueBookingSlot,
} from './helpers/test-client';

describe('POS — barcode scan deducts inventory and appends to the bill', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('scanning a real barcode against a real service request deducts stock and appends a real bill line', async () => {
    const barcode = `it-pos-${Date.now()}`;
    const register = await api.post(
      '/inventory',
      {
        barcode,
        item_name: 'POS Test Item',
        category: 'consumables',
        stock_quantity: 10,
        unit_price: 25,
        confirm_password: bo.password,
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(register.status).toBe(201);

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
    const serviceRequestId = confirm.data.service_request_id;

    const scan = await api.post(
      '/pos/scan',
      { barcode, service_request_id: serviceRequestId, quantity_used: 2 },
      { headers: authHeader(bo.accessToken) },
    );
    expect(scan.status).toBe(201);
    expect(scan.data.success).toBe(true);
    expect(scan.data.remaining_stock).toBe(8);
    expect(scan.data.billing.amount_added).toBe(50); // 2 * 25

    const bill = await api.get(`/billing/${serviceRequestId}`, {
      headers: authHeader(bo.accessToken),
    });
    expect(bill.status).toBe(200);
    expect(bill.data.total_amount).toBeGreaterThanOrEqual(50);

    // GAP FIX, 2026-12-01: compileBill's line_items used to show
    // "Item ID: <uuid> (2x)" (a self-documented placeholder, per the
    // backend's own prior comment) instead of the real item name -- now
    // resolved via a second read against inventory.inventory, same
    // cross-schema-read pattern already used throughout this codebase.
    const line = bill.data.line_items.find((li: any) => li.amount === 50);
    expect(line).toBeTruthy();
    expect(line.description).toContain('POS Test Item');
    expect(line.description).not.toContain('Item ID:');

    // GAP FIX, 2026-12-01: pay_bill existed with zero real Frontend caller
    // (now wired into Front Desk's Check Out flow -- FinalBillModal.jsx) --
    // this confirms the endpoint itself still closes the ITIL ticket
    // correctly end-to-end.
    const pay = await api.patch(
      `/billing/pay/${serviceRequestId}`,
      { payment_method: 'cash', amount_tendered: bill.data.total_amount, confirmed: true },
      { headers: authHeader(bo.accessToken) },
    );
    expect(pay.status).toBe(200);
    expect(pay.data.payment_status).toBe('Paid');
    expect(pay.data.itil_status).toBe('Closed');

    // Test-suite hygiene: deactivates the registered item instead of
    // leaving it in the catalog forever (same reasoning as
    // inventory-catalog.spec.ts).
    await deactivateTestItem(bo, register.data.item_id);
  }, 60000); // chains item registration + booking + confirm(+email) + scan + bill; can exceed 30s under full-suite load

  it('rejects a Pet Owner from using the POS (staff/attendant only)', async () => {
    const res = await api.post(
      '/pos/scan',
      {
        barcode: 'irrelevant',
        service_request_id: 'irrelevant',
        quantity_used: 1,
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(403);
  });
});
