import { createClient } from '@supabase/supabase-js';
import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

const admin = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
);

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

  // GAP FIX: masterCheckInWorkflow's kennel-assignment write used an
  // unconditional .eq('kennel_id', ...) update -- selectBestKennel's own
  // SELECT (status='available') isn't atomic with that write, so two
  // concurrent check-ins for the same species that both read the same
  // "best" kennel as available could both succeed, the second silently
  // clobbering the first pet's occupancy with no error. Same root cause as
  // (though not identical to) the silent-success-on-0-rows bug class, found
  // during that audit. Fixed to re-check status/current_pet_id atomically
  // in the same write, matching reassignKennel's own already-proven occupy
  // step -- a lost race now surfaces as a clean 409 instead of clobbering.
  //
  // Narrows every other available Cat kennel to 'maintenance' first so both
  // concurrent requests are deterministically forced onto the same single
  // candidate (selectBestKennel's own candidate order is
  // kennel_number-ascending, kennel_id-ascending for non-sensitive pets) --
  // without this, two real concurrent requests only collide when OS/network
  // timing happens to overlap their SELECTs, which is not reliable enough
  // for a deterministic test. Reverted in all cases, including on failure.
  it('two concurrent check-ins racing for the same kennel: one succeeds, the other gets a clean 409 (never double-occupancy)', async () => {
    const { data: candidates, error: candidatesError } = await admin
      .schema('core')
      .from('kennels')
      .select('kennel_id, kennel_number')
      .eq('animal_type', 'cat')
      .eq('status', 'available')
      .is('current_pet_id', null)
      .order('kennel_number', { ascending: true });
    if (candidatesError) throw new Error(candidatesError.message);
    if (!candidates || candidates.length === 0) {
      throw new Error('No available Cat kennels to race for in this environment.');
    }

    const [target, ...rest] = candidates;
    if (!target) {
      throw new Error('No available Cat kennels to race for in this environment.');
    }
    const narrowedKennelIds = rest.map((k: any) => k.kennel_id);
    if (narrowedKennelIds.length > 0) {
      const { error } = await admin
        .schema('core')
        .from('kennels')
        .update({ status: 'maintenance' })
        .in('kennel_id', narrowedKennelIds);
      if (error) throw new Error(error.message);
    }

    try {
      const makeCatPet = async (label: string) => {
        const petRes = await api.post(
          '/qr-tracking/core/pets',
          { name: `IT-Race-Cat-${label}-${Date.now()}`, species: 'Cat', weight: 4 },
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
            size: 'Cat',
            type_option: 'Bath & Blow-Dry / Full Shave Only',
          },
          { headers: authHeader(po.accessToken) },
        );
        const confirm = await api.patch(
          `/booking/manage/${submit.data.booking_id}/confirm`,
          {},
          { headers: authHeader(bo.accessToken) },
        );
        const generateQr = await api.post(
          '/tracking/generate',
          { pet_id: petId },
          { headers: authHeader(bo.accessToken) },
        );
        return {
          qrString: generateQr.data.qr_string as string,
          serviceRequestId: confirm.data.service_request_id as string,
        };
      };

      const [petA, petB] = await Promise.all([
        makeCatPet('A'),
        makeCatPet('B'),
      ]);

      const checkIn = (p: { qrString: string; serviceRequestId: string }) =>
        api.post(
          '/tracking/check-in',
          {
            qr_string: p.qrString,
            service_request_id: p.serviceRequestId,
          },
          { headers: authHeader(bo.accessToken) },
        );

      const [resA, resB] = await Promise.all([
        checkIn(petA),
        checkIn(petB),
      ]);

      const results = [resA, resB];
      const successes = results.filter((r) => r.status === 201);
      const conflicts = results.filter((r) => r.status === 409);

      // Release the kennel before asserting, not after -- an assertion
      // throw must never skip this, or a failed run leaves a real kennel
      // stuck occupied for every run after it (confirmed live: an earlier
      // failed run of this exact test did exactly that).
      const winner = successes[0];
      if (winner) {
        await api.post(
          '/tracking/check-out',
          { kennel_id: winner.data.data.assigned_kennel.kennel_id },
          { headers: authHeader(bo.accessToken) },
        );
      }

      // Both outcomes together must account for both requests -- no other
      // status is valid here.
      expect(successes.length + conflicts.length).toBe(2);
      // Narrowed to exactly one candidate kennel: whichever request's
      // SELECT+write runs first always wins it, so exactly one request must
      // lose -- this is the real invariant the original bug violated
      // (both could win). The loser surfaces one of two valid 409s
      // depending on exactly how tightly the two requests overlapped: if
      // its own SELECT raced the winner's write and lost, it hits the new
      // atomic-conflict message; if its SELECT ran strictly after the
      // winner's write already committed (the two weren't quite
      // concurrent enough this run), it hits the pre-existing "no
      // candidates left" 409 instead. Both are correct, non-clobbering
      // outcomes -- only a literal double-occupancy would be the bug.
      expect(successes.length).toBe(1);
      expect(conflicts.length).toBe(1);
      expect(conflicts[0]?.data.message).toMatch(
        /just taken by another check-in|No available kennels/,
      );
      expect(winner?.data.data.assigned_kennel.kennel_id).toBe(
        target.kennel_id,
      );
    } finally {
      if (narrowedKennelIds.length > 0) {
        await admin
          .schema('core')
          .from('kennels')
          .update({ status: 'available' })
          .in('kennel_id', narrowedKennelIds);
      }
    }
  }, 60000);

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
