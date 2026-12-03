import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

// This is a real, chained workflow — each step depends on state the previous
// step created (exactly how a front desk/attendant would actually use these
// endpoints in order: book -> confirm -> QR -> check-in -> scan -> log ->
// feed -> status -> feedback -> check-out). One test, not split up, since
// splitting would mean re-deriving the same chain of state repeatedly for
// no benefit.
//
// Uses Cat species, not the shared createTestPet helper (which defaults to
// Dog) — the real Dog kennel pool in this environment was exhausted by
// check-in never having a release mechanism (now fixed, see
// kennel-checkout.spec.ts), but old stuck occupied Dog kennels from before
// that fix still remain stuck. Cat avoids competing for that scarce,
// unrelated resource. This test also releases its own kennel at the end,
// so it never contributes to exhausting whichever species it uses.
describe('QR Tracking — full check-in and activity workflow', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('walks the real booking -> confirm -> check-in -> scan -> activity -> status -> feedback -> check-out chain', async () => {
    const petRes = await api.post(
      '/qr-tracking/core/pets',
      { name: `IT-Workflow-Cat-${Date.now()}`, species: 'Cat', weight: 4 },
      { headers: authHeader(po.accessToken) },
    );
    const petId = petRes.data.pet_id;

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
    expect(submit.status).toBe(201);

    const confirm = await api.patch(
      `/booking/manage/${submit.data.booking_id}/confirm`,
      {},
      { headers: authHeader(bo.accessToken) },
    );
    expect(confirm.status).toBe(200);
    const serviceRequestId = confirm.data.service_request_id;

    const generateQr = await api.post(
      '/tracking/generate',
      { pet_id: petId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(generateQr.status).toBe(201);
    const qrString = generateQr.data.qr_string;

    const checkIn = await api.post(
      '/tracking/check-in',
      { qr_string: qrString, service_request_id: serviceRequestId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(checkIn.status).toBe(201);
    const kennelId = checkIn.data.data.assigned_kennel.kennel_id;

    const scan = await api.post(
      '/tracking/scan-kennel',
      { kennel_id: kennelId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(scan.status).toBe(201);
    expect(scan.data.success).toBe(true);
    expect(scan.data.pet.pet_id).toBe(petId);

    const logActivity = await api.post(
      '/tracking/activity',
      {
        service_request_id: serviceRequestId,
        pet_id: petId,
        kennel_id: kennelId,
        activity_type: 'Fed',
        notes: 'Integration test activity',
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(logActivity.status).toBe(201);

    const feed = await api.get(`/tracking/feed/${petId}`, {
      headers: authHeader(po.accessToken),
    });
    expect(feed.status).toBe(200);
    const stay = feed.data.stays.find(
      (s: any) => s.service_request_id === serviceRequestId,
    );
    expect(stay).toBeDefined();
    expect(
      stay.activities.some(
        (a: any) => a.log_id === logActivity.data.log_id,
      ),
    ).toBe(true);

    const updateStatus = await api.patch(
      '/tracking/status',
      { service_request_id: serviceRequestId, new_status: 'Under Care' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(updateStatus.status).toBe(200);
    expect(updateStatus.data.new_status).toBe('Under Care');

    // GAP FIX: releases the kennel this test occupied. Before check-out
    // existed, every run of this test permanently consumed one real kennel
    // with no way to get it back — repeated runs eventually exhausted the
    // whole Dog kennel pool (the actual bug that led to check-out being
    // built). Cleaning up here stops this specific test from ever
    // contributing to that again.
    //
    // GAP FIX: moved before /feedback — check-out is what actually sets
    // service_requests.status to 'completed' (see checkOutKennel in
    // qr-tracking.service.ts), and submitFeedback requires that status.
    // Calling feedback first always 409'd; this matches the real order a
    // Front Desk/Attendant would use it in.
    const checkOut = await api.post(
      '/tracking/check-out',
      { kennel_id: kennelId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(checkOut.status).toBe(201);

    const feedback = await api.post(
      '/feedback',
      {
        service_request_id: serviceRequestId,
        rating: 5,
        comments: 'Integration test feedback',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(feedback.status).toBe(201);
  }, 90000); // ~11 chained real HTTP calls; needs more headroom now that the full suite (21 files) runs 5+ minutes

  it('logActivity rejects a kennel/pet combination that does not actually match (data-integrity check)', async () => {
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

    const res = await api.post(
      '/tracking/activity',
      {
        service_request_id: serviceRequestId,
        pet_id: petId,
        kennel_id: '00000000-0000-0000-0000-000000000000',
        activity_type: 'Fed',
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(409);
    expect(res.data.message).toContain('Data Integrity Failure');
  });
});
