import { createClient } from '@supabase/supabase-js';
import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

// Tiny 1x1 transparent PNG -- content doesn't matter, only that the upload
// itself succeeds (same fixture used by payment-proofs.spec.ts).
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const admin = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
);

// GAP FIX, 2026-12-01: Front Desk confirming a booking has never required
// payment to be verified first (by design -- the slot is already held the
// moment the booking is made, confirming doesn't change that). But
// executeConfirmationWorkflow never touched payment_deadline either, and
// expireStaleBookingForSlot/expireStaleBookingsForDate/getMyBookings' own
// companion check used to only ever match status='pending' -- so a booking
// Front Desk confirmed WITHOUT payment being verified held its slot
// *forever*, with no automatic cleanup, unlike an unconfirmed one. This
// suite covers the fix: the same original 15-minute deadline (never
// reset/extended by confirming) now keeps applying after confirm too.
describe('Confirmed-but-unpaid booking expiry', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  async function submitAndConfirmUnpaidBooking(): Promise<{
    bookingId: string;
    slot: { date: string; time: string };
  }> {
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
    if (!submit.data?.success) {
      throw new Error(
        `Failed to submit test booking: ${JSON.stringify(submit.data)}`,
      );
    }
    const bookingId = submit.data.booking_id;

    const confirm = await api.patch(
      `/booking/manage/${bookingId}/confirm`,
      {},
      { headers: authHeader(bo.accessToken) },
    );
    if (confirm.status !== 200) {
      throw new Error(
        `Failed to confirm test booking: ${JSON.stringify(confirm.data)}`,
      );
    }

    return { bookingId, slot };
  }

  // Backdates payment_deadline directly -- never written by any HTTP
  // endpoint, so this is the only deterministic way to simulate "the
  // 15-minute window already passed" without a real-time wait in a test.
  async function backdateDeadline(bookingId: string): Promise<void> {
    const { error } = await admin
      .schema('booking')
      .from('bookings')
      .update({
        payment_deadline: new Date(Date.now() - 60 * 1000).toISOString(),
      })
      .eq('booking_id', bookingId);
    if (error)
      throw new Error(`Failed to backdate payment_deadline: ${error.message}`);
  }

  async function getBookingStatus(bookingId: string): Promise<string> {
    const { data, error } = await admin
      .schema('booking')
      .from('bookings')
      .select('status')
      .eq('booking_id', bookingId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data?.status;
  }

  it('confirming a booking does not clear its payment-proof deadline', async () => {
    const { bookingId } = await submitAndConfirmUnpaidBooking();
    const { data } = await admin
      .schema('booking')
      .from('bookings')
      .select('status, payment_status, payment_deadline')
      .eq('booking_id', bookingId)
      .maybeSingle();
    expect(data?.status).toBe('confirmed');
    expect(data?.payment_status).toBe('unpaid');
    expect(data?.payment_deadline).toBeTruthy();
  }, 30000);

  it('a confirmed-but-unpaid booking past its deadline expires and frees the slot for a new booking', async () => {
    const { bookingId, slot } = await submitAndConfirmUnpaidBooking();
    await backdateDeadline(bookingId);

    // Submitting a new booking for the exact same slot is what runs
    // expireStaleBookingForSlot -- the same check a real new customer
    // claiming that slot would trigger.
    const petId2 = await createTestPet(po.accessToken);
    const newSubmit = await api.post(
      '/booking/submit',
      {
        pet_id: petId2,
        service_type: 'daycare',
        booking_date: slot.date,
        time_slot: slot.time,
        total_price: 500,
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(newSubmit.status).toBe(201);
    expect(newSubmit.data.success).toBe(true);

    expect(await getBookingStatus(bookingId)).toBe('expired');
  }, 30000);

  it('late payment proof still goes through if the slot was never reclaimed', async () => {
    const { bookingId } = await submitAndConfirmUnpaidBooking();
    await backdateDeadline(bookingId);

    // Expiry is lazy-checked (no cron) -- it only actually flips the row
    // when one of the real trigger points runs. GET /booking/my-bookings
    // runs the owner-scoped one without touching the slot at all, so this
    // simulates "the window passed and something else already noticed"
    // before the late upload arrives.
    await api.get('/booking/my-bookings', { headers: authHeader(po.accessToken) });
    expect(await getBookingStatus(bookingId)).toBe('expired');

    const upload = await api.post(
      '/payments/proof',
      {
        reference_type: 'booking',
        reference_id: bookingId,
        reference_number: `IT-LATE-${Date.now()}`,
        image_base64: TINY_PNG_BASE64,
        mime_type: 'image/png',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(upload.status).toBe(201);

    // Reinstated to 'pending', not straight back to 'confirmed' -- same
    // existing behavior as a booking that was never confirmed, so Front
    // Desk re-reviews it rather than it silently resuming as confirmed.
    expect(await getBookingStatus(bookingId)).toBe('pending');
  }, 30000);

  it('late payment proof is rejected once another booking has claimed the slot', async () => {
    const { bookingId, slot } = await submitAndConfirmUnpaidBooking();
    await backdateDeadline(bookingId);

    const petId2 = await createTestPet(po.accessToken);
    const newSubmit = await api.post(
      '/booking/submit',
      {
        pet_id: petId2,
        service_type: 'daycare',
        booking_date: slot.date,
        time_slot: slot.time,
        total_price: 500,
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(newSubmit.status).toBe(201);

    const upload = await api.post(
      '/payments/proof',
      {
        reference_type: 'booking',
        reference_id: bookingId,
        reference_number: `IT-LATE2-${Date.now()}`,
        image_base64: TINY_PNG_BASE64,
        mime_type: 'image/png',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(upload.status).toBe(409);
  }, 30000);
});
