import { api, authHeader, createTestPet, loadSharedAccount, TestAccount, uniqueBookingSlot } from './helpers/test-client';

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
      { pet_id: petId, service_type: 'daycare', booking_date: slot.date, time_slot: slot.time, total_price: 500 },
      { headers: authHeader(po.accessToken) },
    );

    // page_size set generously high — the list now defaults to page 1/20
    // (see pagination.spec.ts), and this session has accumulated many
    // real bookings sorted by appointment_time, not creation time.
    const res = await api.get('/booking/manage/list', { params: { page_size: 10000 }, headers: authHeader(bo.accessToken) });
    expect(res.status).toBe(200);
    expect(res.data.bookings.some((b: any) => b.booking_id === submit.data.booking_id)).toBe(true);
  });

  it('GET /booking/manage/list rejects a Pet Owner (staff-only)', async () => {
    const res = await api.get('/booking/manage/list', { headers: authHeader(po.accessToken) });
    expect(res.status).toBe(403);
  });

  it("GET /booking/my-bookings returns only the caller's own bookings", async () => {
    const petId = await createTestPet(po.accessToken);
    const slot = uniqueBookingSlot();
    const submit = await api.post(
      '/booking/submit',
      { pet_id: petId, service_type: 'daycare', booking_date: slot.date, time_slot: slot.time, total_price: 500 },
      { headers: authHeader(po.accessToken) },
    );

    // page_size 500 — this endpoint is capped there by design (single-owner
    // data), and the shared po account accumulates real bookings across runs,
    // so the default page (20, soonest-upcoming-first) isn't guaranteed to
    // include the one just submitted here.
    const res = await api.get('/booking/my-bookings', { params: { page_size: 500 }, headers: authHeader(po.accessToken) });
    expect(res.status).toBe(200);
    expect(res.data.data.some((b: any) => b.booking_id === submit.data.booking_id)).toBe(true);
    expect(res.data.data.every((b: any) => b.owner_id === po.userId)).toBe(true);
  });
});
