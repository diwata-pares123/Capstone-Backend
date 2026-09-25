import { api, authHeader, createTestPet, loadSharedAccount, TestAccount, uniqueBookingSlot } from './helpers/test-client';

// This is a real, chained workflow — each step depends on state the previous
// step created (exactly how a front desk/attendant would actually use these
// endpoints in order: book -> confirm -> QR -> check-in -> scan -> log ->
// feed -> status -> feedback). One test, not split up, since splitting would
// mean re-deriving the same chain of state repeatedly for no benefit.
//
// This depends on a real, limited resource: at least one available Dog
// kennel in core.kennels. If that's ever exhausted, this test failing is a
// genuine environment finding, not a false negative to work around.
describe('QR Tracking — full check-in and activity workflow', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('walks the real booking -> confirm -> check-in -> scan -> activity -> status -> feedback chain', async () => {
    const petId = await createTestPet(po.accessToken);

    const slot = uniqueBookingSlot();
    const submit = await api.post(
      '/booking/submit',
      { pet_id: petId, service_type: 'grooming', booking_date: slot.date, time_slot: slot.time },
      { headers: authHeader(po.accessToken) },
    );
    expect(submit.status).toBe(201);

    const confirm = await api.patch(`/booking/manage/${submit.data.booking_id}/confirm`, {}, { headers: authHeader(bo.accessToken) });
    expect(confirm.status).toBe(200);
    const serviceRequestId = confirm.data.service_request_id;

    const generateQr = await api.post('/tracking/generate', { pet_id: petId }, { headers: authHeader(bo.accessToken) });
    expect(generateQr.status).toBe(201);
    const qrString = generateQr.data.qr_string;

    const checkIn = await api.post(
      '/tracking/check-in',
      { qr_string: qrString, service_request_id: serviceRequestId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(checkIn.status).toBe(201);
    const kennelId = checkIn.data.data.assigned_kennel.kennel_id;

    const scan = await api.post('/tracking/scan-kennel', { kennel_id: kennelId }, { headers: authHeader(bo.accessToken) });
    expect(scan.status).toBe(201);
    expect(scan.data.success).toBe(true);
    expect(scan.data.pet.pet_id).toBe(petId);

    const logActivity = await api.post(
      '/tracking/activity',
      { service_request_id: serviceRequestId, pet_id: petId, kennel_id: kennelId, activity_type: 'Fed', notes: 'Integration test activity' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(logActivity.status).toBe(201);

    const feed = await api.get(`/tracking/feed/${petId}`, { headers: authHeader(po.accessToken) });
    expect(feed.status).toBe(200);
    expect(feed.data.activity_feed.some((a: any) => a.log_id === logActivity.data.log_id)).toBe(true);

    const updateStatus = await api.patch(
      '/tracking/status',
      { service_request_id: serviceRequestId, new_status: 'Under Care' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(updateStatus.status).toBe(200);
    expect(updateStatus.data.new_status).toBe('Under Care');

    const feedback = await api.post(
      '/feedback',
      { service_request_id: serviceRequestId, rating: 5, comments: 'Integration test feedback' },
      { headers: authHeader(po.accessToken) },
    );
    expect(feedback.status).toBe(201);
  }, 60000); // ~10 chained real HTTP calls; the default 30s can be too tight under full-suite load

  it('logActivity rejects a kennel/pet combination that does not actually match (data-integrity check)', async () => {
    const petId = await createTestPet(po.accessToken);
    const slot = uniqueBookingSlot();
    const submit = await api.post(
      '/booking/submit',
      { pet_id: petId, service_type: 'grooming', booking_date: slot.date, time_slot: slot.time },
      { headers: authHeader(po.accessToken) },
    );
    const confirm = await api.patch(`/booking/manage/${submit.data.booking_id}/confirm`, {}, { headers: authHeader(bo.accessToken) });
    const serviceRequestId = confirm.data.service_request_id;

    const res = await api.post(
      '/tracking/activity',
      { service_request_id: serviceRequestId, pet_id: petId, kennel_id: '00000000-0000-0000-0000-000000000000', activity_type: 'Fed' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(409);
    expect(res.data.message).toContain('Data Integrity Failure');
  });
});
