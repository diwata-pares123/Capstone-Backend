import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

describe('Booking — staff list and my-bookings', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('GET /booking/manage/list (staff) includes a freshly submitted booking', async () => {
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

    // GAP FIX (found live, first real CI run of this suite): page_size was
    // set to 10000 assuming that's "generously high" enough to return
    // everything, but getBookingList (booking.service.ts) deliberately
    // caps page_size at 500 regardless of what's requested — a real,
    // documented fix for a different bug (unbounded resolveNames .in()
    // chunking). Against the real table (4,606+ rows, sorted by
    // appointment_time, not creation time), a fresh booking with a random
    // future date has no guaranteed spot in the first 500. Filtering by
    // this exact booking's own date instead is deterministic regardless of
    // total row count, and exercises the endpoint's real `date` filter
    // rather than working around pagination.
    const res = await api.get('/booking/manage/list', {
      params: { date: slot.date, page_size: 500 },
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(
      res.data.bookings.some(
        (b: any) => b.booking_id === submit.data.booking_id,
      ),
    ).toBe(true);
  });

  it('GET /booking/manage/list rejects a Pet Owner (staff-only)', async () => {
    const res = await api.get('/booking/manage/list', {
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(403);
  });

  it("GET /booking/my-bookings returns only the caller's own bookings", async () => {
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

    // page_size 500 — this endpoint is capped there by design (single-owner
    // data), and the shared po account accumulates real bookings across runs,
    // so the default page (20, soonest-upcoming-first) isn't guaranteed to
    // include the one just submitted here.
    const res = await api.get('/booking/my-bookings', {
      params: { page_size: 500 },
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(200);
    expect(
      res.data.data.some((b: any) => b.booking_id === submit.data.booking_id),
    ).toBe(true);
    expect(res.data.data.every((b: any) => b.owner_id === po.userId)).toBe(
      true,
    );
  });
});
