import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
  uniqueBookingSlot,
} from './helpers/test-client';

// GAP FIX: ServiceBookingPage.jsx's style-reference photo/notes used to go
// straight to localStorage (groomingStore.js) and never reach the backend —
// this is the real flow behind it, mirroring submitWaiver's exact upload +
// check-then-insert-or-update pattern.
describe('Booking — style reference (grooming notes/photo)', () => {
  let bo: TestAccount;
  let po: TestAccount;
  let fd: TestAccount;
  let bookingId: string;
  let petId: string;
  let bookingDate: string;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
    fd = loadSharedAccount('fd');

    petId = await createTestPet(po.accessToken);
    const slot = uniqueBookingSlot();
    bookingDate = slot.date;
    const submit = await api.post(
      '/booking/submit',
      {
        pet_id: petId,
        service_type: 'grooming',
        booking_date: slot.date,
        time_slot: slot.time,
        size: 'Dog Medium (7.01kg - 12kg)',
        type_option: 'Full Grooming',
      },
      { headers: authHeader(po.accessToken) },
    );
    bookingId = submit.data.booking_id;
  });

  it('POST /booking/style-reference saves notes + photo, visible on booking/manage/list', async () => {
    const res = await api.post(
      '/booking/style-reference',
      {
        booking_id: bookingId,
        pet_id: petId,
        notes: 'Keep the ears long, trim the tail short.',
        image_base64:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        mime_type: 'image/png',
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.style_reference.notes).toBe(
      'Keep the ears long, trim the tail short.',
    );

    const list = await api.get('/booking/manage/list', {
      params: { date: bookingDate, page_size: 500 },
      headers: authHeader(bo.accessToken),
    });
    const booking = list.data.bookings.find(
      (b: any) => b.booking_id === bookingId,
    );
    expect(booking.style_reference_notes).toBe(
      'Keep the ears long, trim the tail short.',
    );
    expect(booking.style_reference_image_url).toMatch(/^https:\/\//);
  });

  it('re-submitting notes-only keeps the previously uploaded photo', async () => {
    const res = await api.post(
      '/booking/style-reference',
      { booking_id: bookingId, pet_id: petId, notes: 'Updated notes only.' },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.style_reference.notes).toBe('Updated notes only.');
    expect(res.data.style_reference.image_path).toBeTruthy();
  });

  it('rejects a non-Pet-Owner caller (Front Desk)', async () => {
    const res = await api.post(
      '/booking/style-reference',
      { booking_id: bookingId, pet_id: petId, notes: 'should fail' },
      { headers: authHeader(fd.accessToken) },
    );
    expect(res.status).toBe(403);
  });
});
