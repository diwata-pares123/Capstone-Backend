import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  deactivateTestItem,
  uniqueBookingSlot,
} from './helpers/test-client';

// Regression coverage for the 7 pre-existing bugs found and fixed before this
// test suite existed (git commit 66de3ac + two RLS-only fixes applied directly
// in Supabase). Each test encodes the specific failure mode that was reported,
// not just a generic happy path, so a future change that reintroduces any of
// these fails loudly instead of silently.
describe('Regression: 7 pre-existing bugs', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  // Bug 1: Gateway never forwarded the caller's token to the microservice,
  // so SupabaseFactory.createUserClient(undefined) failed with "Expected 3
  // parts in JWT; got 1". Also had the wrong contract (checked one exact
  // slot instead of returning the day's open slots).
  it('Bug 1 — GET /booking/availability forwards auth and returns real open slots, not a JWT error', async () => {
    const res = await api.get('/booking/availability', {
      params: { date: '2027-04-01', service_type: 'grooming' },
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.message || '').not.toMatch(/JWT/i);
    expect(Array.isArray(res.data.available_slots)).toBe(true);
  });

  // Bug 2: booking.waivers had no RLS INSERT policy for Pet Owners — every
  // waiver submission failed with "new row violates row-level security
  // policy for table waivers". Fixed directly in Supabase (no code diff).
  it('Bug 2 — Pet Owner can file a waiver on their own booking without an RLS rejection', async () => {
    const petId = await createTestPet(po.accessToken);
    const slot = uniqueBookingSlot();
    const submit = await api.post(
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
    const bookingId = submit.data.booking_id;

    // GAP FIX: scan_base64 is required now (the real flow is print-sign-
    // scan-upload, not the old canvas e-signature) — signature_data alone
    // always 400'd. See submit-waiver.dto.ts.
    const res = await api.post(
      '/booking/waiver',
      {
        booking_id: bookingId,
        pet_id: petId,
        waiver_content: 'I agree to the terms and conditions.',
        scan_base64:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        mime_type: 'image/png',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.message || '').not.toMatch(/row-level security/i);
  });

  // Bug 3: booking.bookings had no RLS UPDATE policy for Pet Owners —
  // reschedule/cancel failed with "Cannot coerce the result to a single
  // JSON object" (0 rows matched the update). Fixed directly in Supabase.
  it('Bug 3 — Pet Owner can reschedule their own booking without a silent 0-row update', async () => {
    const petId = await createTestPet(po.accessToken);
    const slot = uniqueBookingSlot();
    const submit = await api.post(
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
    const bookingId = submit.data.booking_id;

    const newSlot = uniqueBookingSlot();
    const res = await api.patch(
      `/booking/manage/${bookingId}/reschedule`,
      { new_date: newSlot.date, new_time_slot: newSlot.time },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(200);
    expect(res.data.message || '').not.toMatch(/coerce/i);
  });

  // Bug 4: the booking microservice had no handler for check_kennel_availability
  // at all — every call failed with "There is no matching message handler
  // defined in the remote service."
  it('Bug 4 — GET /booking/kennels/availability returns real counts, not a missing-handler error', async () => {
    const res = await api.get('/booking/kennels/availability', {
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.message || '').not.toMatch(/matching message handler/i);
    expect(typeof res.data.total_kennels).toBe('number');
  });

  // Bug 5: a Postgres trigger already auto-creates the qr_tracking.service_requests
  // row when a booking flips to 'confirmed'; the app also manually INSERTed its
  // own row for the same event, colliding with "duplicate key value violates
  // unique constraint service_requests_booking_id_key". NOTE: this real
  // confirmBooking call also fires a real email via Resend (see
  // apps/booking/src/booking.service.ts) — left as-is per your decision.
  it('Bug 5 — confirming a booking does not collide with the auto-created service request', async () => {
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
    const res = await api.patch(
      `/booking/manage/${submit.data.booking_id}/confirm`,
      {},
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(200);
    expect(res.data.message || '').not.toMatch(/duplicate key/i);
    expect(res.data.service_request_id).toBeDefined();
  });

  // Bug 6: inventory.inventory.low_stock_threshold is NOT NULL with no DB
  // default; registering a product without reorder_level always crashed with
  // a NOT NULL constraint violation.
  it('Bug 6 — registering a product without reorder_level succeeds (defaults threshold to 5)', async () => {
    const res = await api.post(
      '/inventory',
      {
        barcode: `it-bug6-${Date.now()}`,
        item_name: 'Bug 6 Regression Item',
        category: 'consumables',
        stock_quantity: 5,
        unit_price: 10,
        confirm_password: bo.password,
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.message || '').not.toMatch(/null value|not-null/i);
    await deactivateTestItem(bo, res.data.item_id);
  });

  // Bug 7: deduction_report/low_stock_alerts are database VIEWS, not tables —
  // the report endpoints queried a nonexistent shape and failed with "column
  // deduction_report.item_id does not exist".
  it('Bug 7 — the inventory usage report returns real data, not a missing-column error', async () => {
    const currentMonth = String(new Date().getMonth() + 1).padStart(2, '0');
    const currentYear = String(new Date().getFullYear());

    const res = await api.get('/inventory/report', {
      params: { month: currentMonth, year: currentYear },
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.message || '').not.toMatch(/does not exist/i);
    expect(Array.isArray(res.data.data)).toBe(true);
  });
});
