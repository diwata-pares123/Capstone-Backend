import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

// Tiny 1x1 transparent PNG -- content doesn't matter, only that each upload
// lands at its own distinct storage path (keyed by reference_id/booking_id).
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function submitDaycareBooking(poToken: string): Promise<string> {
  const petId = await createTestPet(poToken);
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
    { headers: authHeader(poToken) },
  );
  if (!submit.data?.success)
    throw new Error(
      `Failed to submit test booking: ${JSON.stringify(submit.data)}`,
    );
  return submit.data.booking_id;
}

// GAP FIX this covers: GET /payments (and /payments/queue, same backend
// method) used to generate one Storage signed URL per row via
// Promise.all(rows.map(async row => ...createSignedUrl...)) -- still one
// real network round trip per row despite running concurrently. Confirmed
// live as the root cause of the Payment History tab's ~25-30s load at
// page_size 200 (ManagerPaymentsPage.jsx's own comment independently
// measured and documented this exact number). Now batched via Supabase's
// createSignedUrls (plural, one call for the whole page) -- this test
// exists specifically to catch a mapping regression (two rows' URLs
// silently swapped), which per-row signing can't get wrong but a shared
// path->URL map could if keyed incorrectly.
describe('Payment proofs — signed URL batching', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('two proofs uploaded together each get their own distinct, working screenshot_url', async () => {
    // Bumped to 90000ms, same established fix as kennel-checkout.spec.ts
    // and others -- timed out at the default 30000ms under full-suite CI
    // load (confirmed live, run 46117500943): 2 full submitDaycareBooking
    // chains + 2 uploads + a list + a signed-URL fetch, not a logic bug.
    const bookingIdA = await submitDaycareBooking(po.accessToken);
    const bookingIdB = await submitDaycareBooking(po.accessToken);

    const uploadA = await api.post(
      '/payments/proof',
      {
        reference_type: 'booking',
        reference_id: bookingIdA,
        reference_number: `IT-A-${Date.now()}`,
        image_base64: TINY_PNG_BASE64,
        mime_type: 'image/png',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(uploadA.status).toBe(201);

    const uploadB = await api.post(
      '/payments/proof',
      {
        reference_type: 'booking',
        reference_id: bookingIdB,
        reference_number: `IT-B-${Date.now()}`,
        image_base64: TINY_PNG_BASE64,
        mime_type: 'image/png',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(uploadB.status).toBe(201);

    const listRes = await api.get('/payments', {
      params: { page_size: 500 },
      headers: authHeader(bo.accessToken),
    });
    expect(listRes.status).toBe(200);

    const rows: any[] = listRes.data?.data || [];
    const rowA = rows.find((r) => r.reference_id === bookingIdA);
    const rowB = rows.find((r) => r.reference_id === bookingIdB);
    expect(rowA).toBeTruthy();
    expect(rowB).toBeTruthy();
    expect(rowA.screenshot_url).toBeTruthy();
    expect(rowB.screenshot_url).toBeTruthy();
    // The real regression risk of switching to a shared path->URL map:
    // two different rows silently getting the same (or swapped) URL.
    expect(rowA.screenshot_url).not.toBe(rowB.screenshot_url);

    // The signed URL must actually work, not just be a well-formed string.
    const imageRes = await api.get(rowA.screenshot_url);
    expect(imageRes.status).toBe(200);
  }, 90000);

  // GAP FIX: a stale paymentsService.js comment claimed Front Desk got
  // 403'd here -- the live @Roles(1, 2, 5) gate in payments.controller.ts
  // always allowed it. Locks in the real behavior so this can't silently
  // regress back to matching the old, wrong comment.
  it('allows Front Desk to read the full payment history', async () => {
    const fd = loadSharedAccount('fd');
    const res = await api.get('/payments', {
      params: { page_size: 10 },
      headers: authHeader(fd.accessToken),
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data?.data)).toBe(true);
  });
});

// Same batching fix, same regression risk, applied to booking.service.ts's
// listWaivers (WaiversPage.jsx's review queue).
describe('Waivers — signed URL batching', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('two waivers uploaded together each get their own distinct, working scan_url', async () => {
    const petId = await createTestPet(po.accessToken);
    const bookingIdA = await submitDaycareBooking(po.accessToken);
    const bookingIdB = await submitDaycareBooking(po.accessToken);

    const waiverA = await api.post(
      '/booking/waiver',
      {
        booking_id: bookingIdA,
        pet_id: petId,
        waiver_content: 'IT waiver A',
        scan_base64: TINY_PNG_BASE64,
        mime_type: 'image/png',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(waiverA.status).toBe(201);

    const waiverB = await api.post(
      '/booking/waiver',
      {
        booking_id: bookingIdB,
        pet_id: petId,
        waiver_content: 'IT waiver B',
        scan_base64: TINY_PNG_BASE64,
        mime_type: 'image/png',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(waiverB.status).toBe(201);

    const listRes = await api.get('/booking/waivers', {
      params: { pageSize: 500 },
      headers: authHeader(bo.accessToken),
    });
    expect(listRes.status).toBe(200);

    const rows: any[] = listRes.data?.data || [];
    const rowA = rows.find((r) => r.booking_id === bookingIdA);
    const rowB = rows.find((r) => r.booking_id === bookingIdB);
    expect(rowA).toBeTruthy();
    expect(rowB).toBeTruthy();
    expect(rowA.scan_url).toBeTruthy();
    expect(rowB.scan_url).toBeTruthy();
    expect(rowA.scan_url).not.toBe(rowB.scan_url);
  });
});
