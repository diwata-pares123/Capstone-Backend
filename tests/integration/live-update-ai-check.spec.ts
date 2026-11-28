import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  createTestPet,
  loadSharedAccount,
  ROLE,
  uniqueBookingSlot,
} from './helpers/test-client';

// Tiny 1x1 transparent PNG, same fixture payment-proofs.spec.ts uses --
// content doesn't matter, only that it's a real, valid image/png.
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function submitDaycareBooking(
  poToken: string,
): Promise<{ bookingId: string; petId: string }> {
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
  return { bookingId: submit.data.booking_id, petId };
}

async function postLiveUpdate(
  attendantToken: string,
  bookingId: string,
  petId: string,
  title: string,
): Promise<string> {
  const res = await api.post(
    '/tracking/live-updates',
    {
      booking_id: bookingId,
      pet_id: petId,
      title,
      media: `data:image/png;base64,${TINY_PNG_BASE64}`,
      mime: 'image/png',
    },
    { headers: authHeader(attendantToken) },
  );
  if (!res.data?.success)
    throw new Error(
      `Failed to post test live update: ${JSON.stringify(res.data)}`,
    );
  return res.data.data.update_id;
}

async function setMode(boToken: string, mode: 'off' | 'shadow' | 'on') {
  const res = await api.post(
    '/tracking/live-updates/ai-check/settings',
    { mode },
    { headers: authHeader(boToken) },
  );
  if (res.status !== 201)
    throw new Error(
      `Failed to set ai-check mode to ${mode}: ${JSON.stringify(res.data)}`,
    );
}

// Same fire-and-forget reasoning as notifications.spec.ts's own helper --
// the HTTP response returns before the async write to system.notifications
// is guaranteed to land.
async function waitForNotification(
  token: string,
  title: string,
  tries = 10,
  delayMs = 300,
): Promise<any> {
  for (let i = 0; i < tries; i += 1) {
    const res = await api.get('/notifications', { headers: authHeader(token) });
    const match = (res.data?.data || []).find((n: any) => n.title === title);
    if (match) return match;
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });
  }
  return null;
}

describe('Photo AI Check (Live Update photo verification)', () => {
  let bo: TestAccount;
  let po: TestAccount;
  let fd: TestAccount;
  let attendant: TestAccount;
  let mgr: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
    fd = await createTestAccount('photoai-fd', ROLE.FRONT_DESK);
    attendant = await createTestAccount('photoai-att', ROLE.ATTENDANT);
    mgr = await createTestAccount('photoai-mgr', ROLE.MANAGER);
  });

  afterAll(async () => {
    // Leave settings back at the feature's own default so this suite never
    // leaves 'on' (and therefore live notifications) active for whatever
    // runs after it.
    await setMode(bo.accessToken, 'shadow');
  });

  it('GET settings returns a bare object (no success/data wrapper), not 403 for roles 1/2', async () => {
    const res = await api.get('/tracking/live-updates/ai-check/settings', {
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(['off', 'shadow', 'on']).toContain(res.data.mode);
    expect(res.data.success).toBeUndefined();
    expect(res.data.data).toBeUndefined();

    const fdRes = await api.get('/tracking/live-updates/ai-check/settings', {
      headers: authHeader(fd.accessToken),
    });
    expect(fdRes.status).toBe(200);
  });

  it('POST settings (mode) is Business-Owner-only -- Front Desk/Attendant/Manager/Pet Owner all get 403', async () => {
    const asFd = await api.post(
      '/tracking/live-updates/ai-check/settings',
      { mode: 'shadow' },
      { headers: authHeader(fd.accessToken) },
    );
    const asAttendant = await api.post(
      '/tracking/live-updates/ai-check/settings',
      { mode: 'shadow' },
      { headers: authHeader(attendant.accessToken) },
    );
    const asMgr = await api.post(
      '/tracking/live-updates/ai-check/settings',
      { mode: 'shadow' },
      { headers: authHeader(mgr.accessToken) },
    );
    const asPo = await api.post(
      '/tracking/live-updates/ai-check/settings',
      { mode: 'shadow' },
      { headers: authHeader(po.accessToken) },
    );
    expect(asFd.status).toBe(403);
    expect(asAttendant.status).toBe(403);
    expect(asMgr.status).toBe(403);
    expect(asPo.status).toBe(403);

    const asBo = await api.post(
      '/tracking/live-updates/ai-check/settings',
      { mode: 'shadow' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(asBo.status).toBe(201);
    expect(asBo.data.success).toBe(true);
    expect(asBo.data.status).toBe('shadow');
  });

  it('every ai-check/* route requires role 1 or 2 -- 403 for Attendant, Pet Owner, Manager', async () => {
    const routes: Array<[string, string]> = [
      ['get', '/tracking/live-updates/ai-check/pending'],
      ['get', '/tracking/live-updates/ai-check/queue'],
      ['get', '/tracking/live-updates/ai-check/report'],
    ];
    for (const [method, path] of routes) {
      for (const acc of [attendant, po, mgr]) {
        const res = await (api as any)[method](path, {
          headers: authHeader(acc.accessToken),
        });
        expect(res.status).toBe(403);
      }
    }
  });

  it('ai-check/settings is never swallowed by GET /tracking/live-updates/:pet_id -- returns real settings shape, not a pet lookup', async () => {
    const res = await api.get('/tracking/live-updates/ai-check/settings', {
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data).toHaveProperty('mode');
    expect(res.data).not.toHaveProperty('pet_id');
  });

  it('GET /tracking/live-updates/:pet_id includes ai_check for roles 1/2 only, and omits it entirely for roles 3/4', async () => {
    await setMode(bo.accessToken, 'shadow');
    const { bookingId, petId } = await submitDaycareBooking(po.accessToken);
    const updateId = await postLiveUpdate(
      attendant.accessToken,
      bookingId,
      petId,
      'Arrival',
    );

    await api.post(
      '/tracking/live-updates/ai-check/result',
      {
        update_id: updateId,
        match: true,
        confidence: 0.91,
        observed: 'a dog arriving at the facility',
        reason: 'Matches Arrival.',
        model: 'groq:qwen/qwen3.8-27b',
      },
      {
        headers: {
          ...authHeader(bo.accessToken),
          'Idempotency-Key': `photo-check:${updateId}-shadow`,
        },
      },
    );

    const asBo = await api.get(`/tracking/live-updates/${petId}`, {
      headers: authHeader(bo.accessToken),
    });
    expect(asBo.status).toBe(200);
    const boRow = asBo.data.data.find((r: any) => r.update_id === updateId);
    expect(boRow.ai_check).toBeTruthy();
    expect(boRow.ai_check.status).toBe('passed');

    const asFd = await api.get(`/tracking/live-updates/${petId}`, {
      headers: authHeader(fd.accessToken),
    });
    const fdRow = asFd.data.data.find((r: any) => r.update_id === updateId);
    expect(fdRow.ai_check).toBeTruthy();

    const asAttendant = await api.get(`/tracking/live-updates/${petId}`, {
      headers: authHeader(attendant.accessToken),
    });
    const attRow = asAttendant.data.data.find(
      (r: any) => r.update_id === updateId,
    );
    expect(attRow.ai_check).toBeUndefined();

    const asPo = await api.get(`/tracking/live-updates/${petId}`, {
      headers: authHeader(po.accessToken),
    });
    const poRow = asPo.data.data.find((r: any) => r.update_id === updateId);
    expect(poRow.ai_check).toBeUndefined();
    // GAP FIX: submitDaycareBooking + postLiveUpdate + 5 more sequential real
    // HTTP calls as 4 different roles timed out for real under full-suite CI
    // load -- same under-provisioned-timeout class already fixed this way
    // elsewhere in this suite (kennel-checkout.spec.ts etc.), not a logic bug.
  }, 90000);

  it(
    'full worker flow: pending excludes mode=off, includes it once on, result maps to flagged, ' +
      'is idempotent, drops out of pending once checked, shows in the queue, and (mode=on) notifies ' +
      'frontdesk + bussowner exactly once each with a working link',
    async () => {
      const { bookingId, petId } = await submitDaycareBooking(po.accessToken);

      await setMode(bo.accessToken, 'off');
      const offRes = await api.get('/tracking/live-updates/ai-check/pending', {
        headers: authHeader(bo.accessToken),
      });
      expect(offRes.status).toBe(200);
      expect(offRes.data).toEqual([]);

      await setMode(bo.accessToken, 'on');
      const updateId = await postLiveUpdate(
        attendant.accessToken,
        bookingId,
        petId,
        'Playtime',
      );

      const pendingRes = await api.get(
        '/tracking/live-updates/ai-check/pending?limit=50',
        { headers: authHeader(bo.accessToken) },
      );
      expect(pendingRes.status).toBe(200);
      expect(Array.isArray(pendingRes.data)).toBe(true);
      const item = pendingRes.data.find((r: any) => r.update_id === updateId);
      expect(item).toBeTruthy();
      expect(item.booking_id).toBe(bookingId);
      expect(item.pet_id).toBe(petId);
      expect(item.title).toBe('Playtime');
      expect(typeof item.media_url).toBe('string');
      expect(item.media_url.length).toBeGreaterThan(0);
      expect(typeof item.created_at).toBe('string');

      const idemKey = `photo-check:${updateId}`;
      const body = {
        update_id: updateId,
        match: false,
        confidence: 0.95,
        observed: 'an empty kennel, no pet visible',
        reason: 'No animal visible in the frame at all.',
        model: 'groq:qwen/qwen3.8-27b',
      };
      const resultRes = await api.post(
        '/tracking/live-updates/ai-check/result',
        body,
        {
          headers: {
            ...authHeader(bo.accessToken),
            'Idempotency-Key': idemKey,
          },
        },
      );
      expect(resultRes.status).toBe(201);
      expect(resultRes.data.status).toBe('flagged');

      // Idempotent replay: same key, must not throw and must not double-notify (checked below).
      const replayRes = await api.post(
        '/tracking/live-updates/ai-check/result',
        body,
        {
          headers: {
            ...authHeader(bo.accessToken),
            'Idempotency-Key': idemKey,
          },
        },
      );
      expect(replayRes.status).toBe(201);

      const pendingAfter = await api.get(
        '/tracking/live-updates/ai-check/pending?limit=50',
        { headers: authHeader(bo.accessToken) },
      );
      expect(
        pendingAfter.data.find((r: any) => r.update_id === updateId),
      ).toBeUndefined();

      const queueRes = await api.get(
        '/tracking/live-updates/ai-check/queue?status=flagged&page_size=50',
        { headers: authHeader(bo.accessToken) },
      );
      expect(queueRes.status).toBe(200);
      const queued = queueRes.data.data.find(
        (r: any) => r.update_id === updateId,
      );
      expect(queued).toBeTruthy();
      expect(queued.status).toBe('flagged');
      expect(queued.booking_id).toBe(bookingId);

      const notifTitle = `Photo check flagged — update ${updateId}`;
      const fdNotif = await waitForNotification(fd.accessToken, notifTitle);
      const boNotif = await waitForNotification(bo.accessToken, notifTitle);
      expect(fdNotif).toBeTruthy();
      expect(boNotif).toBeTruthy();
      expect(fdNotif.link).toBe('Photo Checks');
      expect(boNotif.link).toBe('Photo Checks');

      // Review it, then confirm review_outcome/reviewed_by land in the queue.
      const reviewRes = await api.patch(
        `/tracking/live-updates/ai-check/${updateId}/review`,
        { review_outcome: 'false_alarm' },
        { headers: authHeader(fd.accessToken) },
      );
      expect(reviewRes.status).toBe(200);
      expect(reviewRes.data.success).toBe(true);

      const queueAfterReview = await api.get(
        `/tracking/live-updates/ai-check/queue?status=flagged&page_size=50`,
        { headers: authHeader(bo.accessToken) },
      );
      const reviewed = queueAfterReview.data.data.find(
        (r: any) => r.update_id === updateId,
      );
      expect(reviewed.review_outcome).toBe('false_alarm');
      expect(reviewed.reviewed_by).toBe(fd.userId);

      const reportRes = await api.get(
        '/tracking/live-updates/ai-check/report',
        { headers: authHeader(bo.accessToken) },
      );
      expect(reportRes.status).toBe(200);
      expect(reportRes.data.success).toBe(true);
      expect(reportRes.data.data.total).toBeGreaterThan(0);
      expect(reportRes.data.data.false_alarms).toBeGreaterThan(0);
      // GAP FIX: ~11 sequential real HTTP calls (submitDaycareBooking,
      // postLiveUpdate, pending x2, result, idempotent replay, queue x2,
      // review, report, plus waitForNotification's own polling) timed out
      // for real under full-suite CI load -- same class already bumped to
      // 90000ms in qr-tracking-workflow.spec.ts for an equivalent chain
      // length, not a logic bug.
    },
    90000,
  );

  it('shadow mode stores a real status but never notifies', async () => {
    // Bumped to 90000ms (same established fix as kennel-checkout.spec.ts
    // and others in this suite) -- timed out at the default 30000ms under
    // full 25-suite CI load (confirmed live, run 46117500943): the real
    // submitDaycareBooking + postLiveUpdate chain this test runs is heavy
    // enough to need it, not a logic bug.
    await setMode(bo.accessToken, 'shadow');
    const { bookingId, petId } = await submitDaycareBooking(po.accessToken);
    const updateId = await postLiveUpdate(
      attendant.accessToken,
      bookingId,
      petId,
      'Walk',
    );

    const body = {
      update_id: updateId,
      match: false,
      confidence: 0.4,
      observed: 'cannot_determine',
      reason: 'Image too dark to tell.',
      model: 'groq:qwen/qwen3.8-27b',
    };
    const resultRes = await api.post(
      '/tracking/live-updates/ai-check/result',
      body,
      {
        headers: {
          ...authHeader(bo.accessToken),
          'Idempotency-Key': `photo-check:${updateId}`,
        },
      },
    );
    expect(resultRes.status).toBe(201);
    expect(resultRes.data.status).toBe('needs_review');

    const notifTitle = `Photo check flagged — update ${updateId}`;
    const notif = await waitForNotification(fd.accessToken, notifTitle, 3, 150);
    expect(notif).toBeFalsy();
  }, 90000);

  it('rejects an out-of-range confidence and an unknown update_id', async () => {
    const badConfidence = await api.post(
      '/tracking/live-updates/ai-check/result',
      {
        update_id: '00000000-0000-0000-0000-000000000000',
        match: true,
        confidence: 1.5,
        observed: 'x',
        reason: 'y',
        model: 'groq:qwen/qwen3.8-27b',
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(badConfidence.status).toBe(400);

    const unknownUpdate = await api.post(
      '/tracking/live-updates/ai-check/result',
      {
        update_id: '00000000-0000-0000-0000-000000000000',
        match: true,
        confidence: 0.9,
        observed: 'x',
        reason: 'y',
        model: 'groq:qwen/qwen3.8-27b',
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(unknownUpdate.status).toBe(404);
  });
});
