import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

// Covers POST /tracking/check-out (apps/qr-tracking/src/qr-tracking.service.ts,
// checkOutKennel). Fixes a real, confirmed production gap: kennel occupancy
// was only ever set at check-in, never released anywhere in the codebase —
// this is the explicit, separate check-out action added to close that,
// per business decision (kept independent of payment/status-update).
//
// Uses Cat species specifically, not the shared createTestPet helper (which
// defaults to Dog) — the real Dog kennel pool in this environment is nearly
// exhausted from repeated testing before this fix existed, so using Cat
// avoids competing for that scarce, unrelated resource.
describe('Kennel check-out', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  async function checkInFreshCat(): Promise<string> {
    const pet = await api.post(
      '/qr-tracking/core/pets',
      { name: `IT-Checkout-Cat-${Date.now()}`, species: 'Cat', weight: 4 },
      { headers: authHeader(po.accessToken) },
    );
    const petId = pet.data.pet_id;

    const slot = uniqueBookingSlot();
    const submit = await api.post(
      '/booking/submit',
      {
        pet_id: petId,
        service_type: 'boarding',
        booking_date: slot.date,
        time_slot: slot.time,
        size: 'Dog Small (7kg & Below)',
        type_option: 'Weekday',
      },
      { headers: authHeader(po.accessToken) },
    );
    const confirm = await api.patch(
      `/booking/manage/${submit.data.booking_id}/confirm`,
      {},
      { headers: authHeader(bo.accessToken) },
    );
    const serviceRequestId = confirm.data.service_request_id;

    const qr = await api.post(
      '/tracking/generate',
      { pet_id: petId },
      { headers: authHeader(bo.accessToken) },
    );
    const checkIn = await api.post(
      '/tracking/check-in',
      { qr_string: qr.data.qr_string, service_request_id: serviceRequestId },
      { headers: authHeader(bo.accessToken) },
    );
    return checkIn.data.data.assigned_kennel.kennel_id;
  }

  it('releases a real occupied kennel back to available', async () => {
    const kennelId = await checkInFreshCat();

    const before = await api.get('/booking/kennels/availability', {
      headers: authHeader(bo.accessToken),
    });
    const availableBefore = before.data.breakdown.cats.available;

    const res = await api.post(
      '/tracking/check-out',
      { kennel_id: kennelId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.success).toBe(true);

    const after = await api.get('/booking/kennels/availability', {
      headers: authHeader(bo.accessToken),
    });
    expect(after.data.breakdown.cats.available).toBe(availableBefore + 1);
    // GAP FIX: checkInFreshCat() chains 5 real sequential HTTP calls before
    // this test's own body even starts — same class of heavy setup as
    // qr-tracking-workflow.spec.ts's ~11-call chain, which was already
    // bumped to 90000ms for the exact same reason (needs headroom once the
    // full 21-file suite is running 5+ minutes). This file never got the
    // same treatment and was the one that kept timing out under sustained
    // full-suite load — not a logic bug, an under-provisioned timeout.
  }, 90000);

  it('rejects checking out a kennel that is already available (not currently occupied)', async () => {
    const kennelId = await checkInFreshCat();
    const first = await api.post(
      '/tracking/check-out',
      { kennel_id: kennelId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(first.status).toBe(201);

    const second = await api.post(
      '/tracking/check-out',
      { kennel_id: kennelId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(second.status).toBe(409);
    expect(second.data.message).toMatch(/not currently occupied/i);
  }, 90000);

  it('returns a clean 404 for a kennel that does not exist', async () => {
    const res = await api.post(
      '/tracking/check-out',
      { kennel_id: '00000000-0000-0000-0000-000000000000' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(404);
    expect(res.data.message).toBe('Kennel not found.');
  });

  it('rejects a Pet Owner (staff only)', async () => {
    const res = await api.post(
      '/tracking/check-out',
      { kennel_id: '00000000-0000-0000-0000-000000000000' },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(403);
  });
});
