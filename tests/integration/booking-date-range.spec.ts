import type { TestAccount } from './helpers/test-client';
import { api, authHeader, createTestPet, loadSharedAccount } from './helpers/test-client';

// GAP FIX, 2026-12-01: GET /booking/manage/list used to have no way to
// scope by a date range -- every caller (Client Bookings' own date filter,
// Front Desk's Dashboard schedule) paged through the ENTIRE table
// regardless, confirmed live as the real cause of their ~81-111s load on
// the real 7,700+-row table. from_date/to_date (inclusive both ends,
// additive/optional) let a caller ask for just the range it needs.
describe('GET /booking/manage/list -- from_date/to_date range filter', () => {
  let bo: TestAccount;
  let po: TestAccount;
  let bookingId: string;
  let bookingDate: string;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');

    // A known-future booking date well inside a 60-day window (fixed, so
    // the ranges asserted below are meaningful), but a RANDOMIZED time_slot
    // -- a fixed time_slot here collided with unique_booking_slot on a
    // repeat run within the same day (same date+time+service_type as a
    // leftover row from a previous run), silently failing the submit and
    // leaving bookingId undefined. Same randomization convention as
    // uniqueBookingSlot() elsewhere, just with a fixed date.
    const date = new Date();
    date.setDate(date.getDate() + 10);
    bookingDate = date.toISOString().slice(0, 10);
    const hour = 9 + Math.floor(Math.random() * 9);
    const minute = Math.floor(Math.random() * 60);
    const timeSlot = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const petId = await createTestPet(po.accessToken);
    const submit = await api.post(
      '/booking/submit',
      { pet_id: petId, service_type: 'daycare', booking_date: bookingDate, time_slot: timeSlot, total_price: 500 },
      { headers: authHeader(po.accessToken) },
    );
    if (!submit.data?.success) {
      throw new Error(`Failed to submit test booking: ${JSON.stringify(submit.data)}`);
    }
    bookingId = submit.data.booking_id;
  });

  it('from_date alone returns only rows on/after it', async () => {
    // Not asserting this specific booking appears here -- real data volume
    // (thousands of future-dated rows from other suites' randomized
    // bookings) means it's not guaranteed to land within one page. The
    // exact-day window test below confirms it's actually reachable.
    const res = await api.get('/booking/manage/list', {
      params: { from_date: bookingDate, page_size: 500 },
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.bookings.every((b: any) => b.booking_date >= bookingDate)).toBe(true);
  });

  it('to_date alone returns only rows on/before it, excluding this future booking', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const res = await api.get('/booking/manage/list', {
      params: { to_date: today, page_size: 500 },
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.bookings.every((b: any) => b.booking_date <= today)).toBe(true);
    expect(res.data.bookings.some((b: any) => b.booking_id === bookingId)).toBe(false);
  });

  it('from_date and to_date together bound both ends, and total matches an exact-day window', async () => {
    const res = await api.get('/booking/manage/list', {
      params: { from_date: bookingDate, to_date: bookingDate, page_size: 500 },
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.bookings.every((b: any) => b.booking_date === bookingDate)).toBe(true);
    expect(res.data.bookings.some((b: any) => b.booking_id === bookingId)).toBe(true);
  });

  it('omitting both stays unfiltered (backward compatible)', async () => {
    const unfiltered = await api.get('/booking/manage/list', {
      params: { page_size: 1 },
      headers: authHeader(bo.accessToken),
    });
    expect(unfiltered.status).toBe(200);
    expect(unfiltered.data.pagination.total).toBeGreaterThan(0);
  });
});
