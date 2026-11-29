import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

// Covers POST /tracking/kennels/reassign (apps/api/src/qr-tracking.controller.ts,
// qr-tracking.service.ts's reassignKennel). Check-in has always
// auto-assigned a kennel with no way to change it after the fact -- this
// is the explicit manual-override action, Front Desk only (business
// decision), kept independent of check-in/check-out itself.
//
// Uses Cat species specifically, not the shared createTestPet helper
// (which defaults to Dog) -- same reasoning as kennel-checkout.spec.ts:
// the real Dog kennel pool is nearly exhausted from repeated testing.
//
// Known flakiness class, confirmed live: the real kennels table is a
// small, finite pool (23 rows total at last check) shared with CI's own
// integration-test job -- there's no separate test Supabase project, so
// this file genuinely competes for the same handful of available Cat
// kennels against whatever else is running against the same real
// backend at that moment (a concurrent CI run, or another manual test
// pass). A transient "not enough free Cat kennels" failure here is this
// known class of resource contention, not necessarily a regression --
// re-run in isolation (nothing else hitting the same backend) before
// treating it as a real bug. Every test below that leaves a kennel
// occupied releases it via the real check-out endpoint before finishing,
// to avoid permanently shrinking the pool on top of that.
describe('Kennel reassignment', () => {
  let bo: TestAccount;
  let fd: TestAccount;
  let po: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
    fd = await createTestAccount('kennel-fd', 2);
  });

  async function checkInFreshCat(): Promise<string> {
    const pet = await api.post(
      '/qr-tracking/core/pets',
      { name: `IT-Reassign-Cat-${Date.now()}`, species: 'Cat', weight: 4 },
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

  async function findAvailableCatKennel(excludeKennelId: string): Promise<string> {
    const res = await api.get('/tracking/kennels?status=available&page_size=100', {
      headers: authHeader(fd.accessToken),
    });
    // GAP FOUND via this test: the real kennels table stores animal_type
    // lowercase ('cat'/'dog'), not matching the Species casing
    // ('Cat'/'Dog') this and kennel-checkout.spec.ts both pass when
    // creating a pet -- confirmed live by querying the real kennel list
    // directly. Filtering on the capitalized form silently matched
    // nothing and misread as a genuinely exhausted kennel pool.
    const match = res.data.data.find(
      (k: any) => k.animal_type === 'cat' && k.kennel_id !== excludeKennelId,
    );
    if (!match) throw new Error('No second available Cat kennel to reassign into — test environment has too few free Cat kennels.');
    return match.kennel_id;
  }

  // GAP FOUND via this test: checkInFreshCat() occupies a real kennel from
  // this environment's finite pool with no matching release anywhere in
  // this file -- every other test here that calls it leaks that kennel
  // permanently. kennel-checkout.spec.ts's own tests only happen to avoid
  // this because checking out IS what they test; this file tests a
  // different action and must release explicitly instead. Confirmed live:
  // running this file leaked enough kennels that a later test in this same
  // file failed outright for lack of a second free Cat kennel to reassign
  // into. Every test below that ends with an occupied kennel now releases
  // it via the real check-out endpoint, same as kennel-checkout.spec.ts's
  // own pattern.
  async function releaseKennel(kennelId: string): Promise<void> {
    await api.post(
      '/tracking/check-out',
      { kennel_id: kennelId },
      { headers: authHeader(bo.accessToken) },
    );
  }

  it('Front Desk moves a checked-in pet to a different available kennel of the same species', async () => {
    const fromKennelId = await checkInFreshCat();
    const toKennelId = await findAvailableCatKennel(fromKennelId);

    const res = await api.post(
      '/tracking/kennels/reassign',
      { from_kennel_id: fromKennelId, to_kennel_id: toKennelId },
      { headers: authHeader(fd.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.success).toBe(true);

    const list = await api.get('/tracking/kennels?page_size=200', {
      headers: authHeader(fd.accessToken),
    });
    const from = list.data.data.find((k: any) => k.kennel_id === fromKennelId);
    const to = list.data.data.find((k: any) => k.kennel_id === toKennelId);
    expect(from.status).toBe('available');
    expect(from.current_pet_id).toBeNull();
    expect(to.status).toBe('occupied');
    expect(to.current_pet_id).not.toBeNull();

    await releaseKennel(toKennelId);
  }, 90000);

  it('rejects reassigning into the same kennel', async () => {
    const fromKennelId = await checkInFreshCat();
    const res = await api.post(
      '/tracking/kennels/reassign',
      { from_kennel_id: fromKennelId, to_kennel_id: fromKennelId },
      { headers: authHeader(fd.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.message).toMatch(/already in that kennel/i);

    await releaseKennel(fromKennelId);
  }, 90000);

  it('rejects reassigning from a kennel that is not currently occupied', async () => {
    const toKennelId = await findAvailableCatKennel('nonexistent-placeholder');
    const res = await api.post(
      '/tracking/kennels/reassign',
      { from_kennel_id: toKennelId, to_kennel_id: toKennelId + '-also-free' },
      { headers: authHeader(fd.accessToken) },
    );
    // from_kennel_id here is a real, available (not occupied) kennel.
    expect(res.status).toBe(409);
    expect(res.data.message).toMatch(/not currently occupied/i);
  });

  it('rejects reassigning into a kennel that is not available', async () => {
    const fromKennelId = await checkInFreshCat();
    const occupiedKennelId = await checkInFreshCat();

    const res = await api.post(
      '/tracking/kennels/reassign',
      { from_kennel_id: fromKennelId, to_kennel_id: occupiedKennelId },
      { headers: authHeader(fd.accessToken) },
    );
    expect(res.status).toBe(409);
    expect(res.data.message).toMatch(/not available/i);

    await releaseKennel(fromKennelId);
    await releaseKennel(occupiedKennelId);
  }, 120000);

  it('returns a clean 404 for a kennel that does not exist', async () => {
    const res = await api.post(
      '/tracking/kennels/reassign',
      { from_kennel_id: '00000000-0000-0000-0000-000000000000', to_kennel_id: '00000000-0000-0000-0000-000000000001' },
      { headers: authHeader(fd.accessToken) },
    );
    expect(res.status).toBe(404);
  });

  it('rejects a Business Owner (Front Desk only)', async () => {
    const res = await api.post(
      '/tracking/kennels/reassign',
      { from_kennel_id: '00000000-0000-0000-0000-000000000000', to_kennel_id: '00000000-0000-0000-0000-000000000001' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(403);
  });
});
