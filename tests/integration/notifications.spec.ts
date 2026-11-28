import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  createTestPet,
  deactivateTestItem,
  loadSharedAccount,
  registerTestItem,
  ROLE,
  uniqueBookingSlot,
} from './helpers/test-client';

// Every gateway notification call (booking.controller.ts's/inventory.controller.ts's
// private `notify`) is deliberately fire-and-forget -- the HTTP response
// returns before the TCP write to qr-tracking's system.notifications table
// is guaranteed to land. Polling instead of asserting immediately after the
// triggering call avoids a flaky race against that async write.
async function waitForNotification(
  token: string,
  title: string,
  bodyIncludes: string,
  tries = 10,
  delayMs = 300,
): Promise<any> {
  for (let i = 0; i < tries; i += 1) {
    const res = await api.get('/notifications', { headers: authHeader(token) });
    const match = (res.data?.data || []).find(
      (n: any) => n.title === title && String(n.body).includes(bodyIncludes),
    );
    if (match) return match;
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });
  }
  return null;
}

async function submitDaycareBooking(poToken: string): Promise<string> {
  const petId = await createTestPet(poToken);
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
    { headers: authHeader(poToken) },
  );
  if (!submit.data?.success)
    throw new Error(
      `Failed to submit test booking: ${JSON.stringify(submit.data)}`,
    );
  return submit.data.booking_id;
}

describe('Notifications — real backend events', () => {
  let bo: TestAccount;
  let po: TestAccount;
  let fd: TestAccount;
  let mgr: TestAccount;
  let groomer: TestAccount;

  // One fd/mgr/groomer account for the whole file (not per-test) — /auth/signup
  // is throttled to 10 req/60s per IP (same bucket zz-rate-limiting.spec.ts
  // deliberately exhausts), and a fresh account per test across 6 tests here
  // alone tipped over that limit on a real run (found live, not a backend bug).
  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
    fd = await createTestAccount('notif-fd', ROLE.FRONT_DESK);
    mgr = await createTestAccount('notif-mgr', ROLE.MANAGER);
    groomer = await createTestAccount('notif-groomer', ROLE.ATTENDANT);
  });

  it('a new booking request notifies Front Desk', async () => {
    const bookingId = await submitDaycareBooking(po.accessToken);

    const found = await waitForNotification(
      fd.accessToken,
      'New booking request',
      bookingId,
    );
    expect(found).toBeTruthy();
  });

  it('confirming a booking notifies the owner', async () => {
    const bookingId = await submitDaycareBooking(po.accessToken);
    const confirm = await api.patch(
      `/booking/manage/${bookingId}/confirm`,
      {},
      { headers: authHeader(bo.accessToken) },
    );
    expect(confirm.status).toBe(200);

    const found = await waitForNotification(
      po.accessToken,
      'Booking confirmed',
      bookingId,
    );
    expect(found).toBeTruthy();
  });

  it('requesting a discount notifies the Business Owner', async () => {
    const bookingId = await submitDaycareBooking(po.accessToken);

    const request = await api.patch(
      `/booking/manage/${bookingId}/discount/request`,
      { percent: 10, reason: 'Integration test discount' },
      { headers: authHeader(fd.accessToken) },
    );
    expect(request.status).toBe(200);

    const found = await waitForNotification(
      bo.accessToken,
      'Discount requested',
      bookingId,
    );
    expect(found).toBeTruthy();
  });

  it('a new purchase request notifies Manager and Business Owner, but not the Front Desk caller who filed it', async () => {
    const itemId = await registerTestItem(bo, 5);

    const save = await api.post(
      `/inventory/${itemId}/purchase-request`,
      {
        quantity_requested: 10,
        requested_by: 'Integration Test Front Desk',
        date_requested: new Date().toISOString().slice(0, 10),
      },
      { headers: authHeader(fd.accessToken) },
    );
    expect(save.status).toBe(201);

    const mgrFound = await waitForNotification(
      mgr.accessToken,
      'New purchase request',
      itemId,
    );
    const boFound = await waitForNotification(
      bo.accessToken,
      'New purchase request',
      itemId,
    );
    expect(mgrFound).toBeTruthy();
    expect(boFound).toBeTruthy();

    // Short polling window (not the full retry budget): this asserts an
    // absence, so it can't wait out the full budget on every run without
    // making the suite slow for a true negative.
    const fdOwn = await waitForNotification(
      fd.accessToken,
      'New purchase request',
      itemId,
      2,
      150,
    );
    expect(fdOwn).toBeFalsy();

    await deactivateTestItem(bo, itemId);
  });

  it('re-saving an existing purchase request does not re-notify (only a genuinely new request does)', async () => {
    const itemId = await registerTestItem(bo, 5);

    const first = await api.post(
      `/inventory/${itemId}/purchase-request`,
      {
        quantity_requested: 5,
        requested_by: 'Integration Test Front Desk',
        date_requested: new Date().toISOString().slice(0, 10),
      },
      { headers: authHeader(fd.accessToken) },
    );
    expect(first.status).toBe(201);
    expect(
      await waitForNotification(
        mgr.accessToken,
        'New purchase request',
        itemId,
      ),
    ).toBeTruthy();

    // Clear this account's unread notifications so the edit below can't
    // accidentally "pass" by matching the first request's own notification.
    await api.patch(
      '/notifications/read',
      {},
      { headers: authHeader(mgr.accessToken) },
    );

    const edit = await api.post(
      `/inventory/${itemId}/purchase-request`,
      {
        quantity_requested: 9,
        requested_by: 'Integration Test Front Desk',
        date_requested: new Date().toISOString().slice(0, 10),
      },
      { headers: authHeader(fd.accessToken) },
    );
    expect(edit.status).toBe(201);

    const res = await api.get('/notifications', {
      headers: authHeader(mgr.accessToken),
      params: { unread_only: 'true' },
    });
    expect(
      (res.data?.data || []).some(
        (n: any) =>
          n.title === 'New purchase request' && String(n.body).includes(itemId),
      ),
    ).toBe(false);

    await deactivateTestItem(bo, itemId);
  });

  it('flagging a grooming consumable for restock notifies Front Desk, Manager, and Business Owner', async () => {
    const list = await api.get('/inventory/grooming-supplies', {
      headers: authHeader(groomer.accessToken),
    });
    expect(list.status).toBe(200);
    const supply = (list.data?.data || [])[0];
    expect(supply).toBeTruthy();

    const res = await api.patch(
      `/inventory/grooming-supplies/${supply.supply_id}/request-restock`,
      {},
      { headers: authHeader(groomer.accessToken) },
    );
    expect(res.status).toBe(200);

    const fdFound = await waitForNotification(
      fd.accessToken,
      'Restock requested',
      supply.name,
    );
    const mgrFound = await waitForNotification(
      mgr.accessToken,
      'Restock requested',
      supply.name,
    );
    const boFound = await waitForNotification(
      bo.accessToken,
      'Restock requested',
      supply.name,
    );
    expect(fdFound).toBeTruthy();
    expect(mgrFound).toBeTruthy();
    expect(boFound).toBeTruthy();
  });
});
