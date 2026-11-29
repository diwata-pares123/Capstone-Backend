import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

// Covers BookingService.rejectIfPast (apps/booking/src/booking.service.ts),
// wired into both createPendingBooking (POST /booking/submit) and
// rescheduleBooking (PATCH /booking/manage/:id/reschedule). Real gap found
// live: a slot hours in the past, Manila wall-clock, still read as "in the
// future" to the container's own UTC clock and sailed through uncaught --
// this guardrail anchors the comparison to Manila wall-clock time
// explicitly instead of trusting the container's ambient timezone.
describe('Booking past-date/time guardrail', () => {
  let po: TestAccount;
  let petId: string;

  // A real date far enough in the past that it's unambiguously "already
  // passed" regardless of timezone or time-of-day -- not an edge-of-day
  // boundary test (that would be inherently flaky against the real wall
  // clock), just proving the guardrail actually fires.
  const PAST_DATE = '2020-01-01';

  beforeAll(async () => {
    po = loadSharedAccount('po');
    petId = await createTestPet(po.accessToken);
  });

  it('rejects submitting a new booking for a date/time that has already passed', async () => {
    const res = await api.post(
      '/booking/submit',
      {
        pet_id: petId,
        service_type: 'daycare',
        booking_date: PAST_DATE,
        time_slot: '10:00',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.message).toMatch(/already passed/i);
  });

  it('rejects the same past date/time given in 12-hour AM/PM format', async () => {
    const res = await api.post(
      '/booking/submit',
      {
        pet_id: petId,
        service_type: 'daycare',
        booking_date: PAST_DATE,
        time_slot: '10:00 AM',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.message).toMatch(/already passed/i);
  });

  it('allows submitting a new booking for a genuinely future date/time', async () => {
    const slot = uniqueBookingSlot();
    const res = await api.post(
      '/booking/submit',
      {
        pet_id: petId,
        service_type: 'daycare',
        booking_date: slot.date,
        time_slot: slot.time,
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.booking_id).toBeTruthy();
  });

  it('rejects rescheduling an existing booking to a date/time that has already passed', async () => {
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

    const res = await api.patch(
      `/booking/manage/${bookingId}/reschedule`,
      { new_date: PAST_DATE, new_time_slot: '10:00' },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(400);
    expect(res.data.message).toMatch(/already passed/i);
  });

  it('allows rescheduling an existing booking to a genuinely future date/time', async () => {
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

    const newSlot = uniqueBookingSlot();
    const res = await api.patch(
      `/booking/manage/${bookingId}/reschedule`,
      { new_date: newSlot.date, new_time_slot: newSlot.time },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
  });
});
