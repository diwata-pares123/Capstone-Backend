import { createClient } from '@supabase/supabase-js';
import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  deactivateTestItem,
  uniqueBookingSlot,
} from './helpers/test-client';

const admin = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
);

describe('POS — barcode scan deducts inventory and appends to the bill', () => {
  let bo: TestAccount;
  let po: TestAccount;
  let fd: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
    fd = loadSharedAccount('fd');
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

  // GAP FIX: deductInventory's stock update ran on the caller's own
  // (non-admin) client. Front Desk has a SELECT policy on inventory.inventory
  // but no matching UPDATE policy -- confirmed live via pg_policies -- so a
  // Front Desk scan reported {success:true, remaining_stock: N-1} while the
  // real row never changed (Supabase returns no error on a 0-row UPDATE).
  // Same silent-success-on-0-rows bug class as cart update/remove, found via
  // a full backend audit. Fixed by moving the write onto the admin client,
  // matching checkout()'s and saveDeliverySlip's existing pattern. Asserts
  // the real DB row, not just the API's response, since that's exactly what
  // the bug lied about.
  it('a Front Desk scan actually deducts the real DB row, not just the API response', async () => {
    const barcode = `it-pos-fd-${Date.now()}`;
    const register = await api.post(
      '/inventory',
      {
        barcode,
        item_name: 'POS FD Test Item',
        category: 'consumables',
        stock_quantity: 10,
        unit_price: 15,
        confirm_password: bo.password,
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(register.status).toBe(201);
    const itemId = register.data.item_id;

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
      { barcode, service_request_id: serviceRequestId, quantity_used: 1 },
      { headers: authHeader(fd.accessToken) },
    );
    expect(scan.status).toBe(201);
    expect(scan.data.success).toBe(true);
    expect(scan.data.remaining_stock).toBe(9);

    const { data: row, error } = await admin
      .schema('inventory')
      .from('inventory')
      .select('stock_quantity')
      .eq('item_id', itemId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    expect(row?.stock_quantity).toBe(9);

    await deactivateTestItem(bo, itemId);
  }, 60000);

  // GAP FIX: gateway orchestration audit, 2026-12-09 -- handleBarcodeScan
  // chains two writes (inventory deduction, then billing append) with no
  // saga/rollback machinery. A billing failure after the deduction already
  // committed used to leave stock silently short with nothing charged for
  // it. Forces a real billing-insert failure (service_request_id is a plain
  // uuid column with no FK, confirmed via Supabase's schema -- a malformed,
  // non-UUID value survives the DTO's @IsString() validation and the
  // essential-check's own best-effort try/catch, then fails for real at
  // append_to_bill's insert) and asserts the deduction was undone, not just
  // that the request failed.
  it('a billing failure after the inventory deduction restores the deducted stock instead of leaving it silently short', async () => {
    const barcode = `it-pos-rollback-${Date.now()}`;
    const register = await api.post(
      '/inventory',
      {
        barcode,
        item_name: 'POS Rollback Test Item',
        category: 'consumables',
        stock_quantity: 10,
        unit_price: 20,
        confirm_password: bo.password,
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(register.status).toBe(201);
    const itemId = register.data.item_id;

    const scan = await api.post(
      '/pos/scan',
      { barcode, service_request_id: 'not-a-real-uuid', quantity_used: 2 },
      { headers: authHeader(bo.accessToken) },
    );
    expect(scan.status).toBe(500);

    const { data: row, error } = await admin
      .schema('inventory')
      .from('inventory')
      .select('stock_quantity')
      .eq('item_id', itemId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    expect(row?.stock_quantity).toBe(10);

    await deactivateTestItem(bo, itemId);
  }, 60000);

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
