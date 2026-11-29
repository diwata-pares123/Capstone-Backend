import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  createTestPet,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

// Covers resolveNames (apps/booking/src/booking.service.ts), as surfaced
// through GET /booking/manage/list -- a query performance fix this
// session merged the two independent owner-name and staff-name lookups
// (both read the same core.users table) into one combined fetch, "with
// zero behavior change" per its own comment. This is the regression test
// for that claim: a single booking that has BOTH a real owner and a real
// assigned staff member must resolve BOTH names correctly together, not
// just one or the other in isolation (the one scenario a broken merge
// would actually show up in).
describe('Booking owner/staff name resolution', () => {
  let bo: TestAccount;
  let fd: TestAccount;
  let po: TestAccount;
  let groomer: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
    fd = await createTestAccount('names-fd', 2);
    groomer = await createTestAccount('names-groomer', 3);
  });

  it('resolves both the real owner name and the real assigned staff name on the same booking', async () => {
    const petId = await createTestPet(po.accessToken);
    const slot = uniqueBookingSlot();
    const submit = await api.post(
      '/booking/submit',
      {
        pet_id: petId,
        service_type: 'daycare',
        booking_date: slot.date,
        time_slot: slot.time,
      },
      { headers: authHeader(po.accessToken) },
    );
    const bookingId = submit.data.booking_id;

    const assign = await api.patch(
      `/booking/manage/${bookingId}/assign-staff`,
      { staff_id: groomer.userId },
      { headers: authHeader(fd.accessToken) },
    );
    expect(assign.status).toBe(200);

    const list = await api.get(`/booking/manage/list?date=${slot.date}&page_size=200`, {
      headers: authHeader(bo.accessToken),
    });
    expect(list.status).toBe(200);
    const row = list.data.bookings.find((b: any) => b.booking_id === bookingId);
    expect(row).toBeTruthy();
    // Exact names, not just "resolved to something" -- global-setup.js
    // names the shared po account "Integration Shared po", and
    // createTestAccount names a fresh one "Integration Test <prefix>".
    expect(row.owner_name).toBe('Integration Shared po');
    expect(row.assigned_staff_name).toBe('Integration Test names-groomer');
  });
});
