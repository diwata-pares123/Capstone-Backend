import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  loadSharedAccount,
} from './helpers/test-client';

// Covers POST/GET/PATCH /inquiries[...] (apps/api/src/inquiries.controller.ts,
// qr-tracking.service.ts's createInquiry/listInquiries/answerInquiry/
// markInquiriesNotified). Real backing store for PawBot's "a staff member
// will assist you soon" escalation -- previously 100% local
// (inquiryStore.js), and addInquiry was never actually called anywhere in
// the real frontend, so the answered-rate metric was genuinely
// unmeasurable before this feature existed.
describe('Client inquiries', () => {
  let bo: TestAccount;
  let fd: TestAccount;
  let po: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
    fd = await createTestAccount('inquiry-fd', 2);
  });

  it('a guest (no token) can submit an inquiry, which shows up unanswered for staff', async () => {
    const create = await api.post('/inquiries', {
      name: 'IT Guest',
      email: 'it-guest@mailinator.com',
      text: `IT test inquiry ${Date.now()}`,
    });
    expect(create.status).toBe(201);
    expect(create.data.success).toBe(true);
    expect(create.data.message).toBe('Inquiry submitted.');
    const inquiry = create.data.data;
    expect(inquiry.status).toBe('unanswered');
    expect(inquiry.owner_id).toBeNull();

    const list = await api.get('/inquiries?status=unanswered', {
      headers: authHeader(bo.accessToken),
    });
    expect(list.status).toBe(200);
    expect(list.data.data.some((i: any) => i.inquiry_id === inquiry.inquiry_id)).toBe(true);
  });

  it('rejects a name/text that is missing or empty', async () => {
    const missingName = await api.post('/inquiries', {
      text: 'No name given',
    });
    expect(missingName.status).toBe(400);

    const emptyText = await api.post('/inquiries', {
      name: 'IT Guest',
      text: '',
    });
    expect(emptyText.status).toBe(400);
  });

  it('rejects a malformed email, but email is optional', async () => {
    const badEmail = await api.post('/inquiries', {
      name: 'IT Guest',
      email: 'not-an-email',
      text: 'Has a bad email',
    });
    expect(badEmail.status).toBe(400);

    const noEmail = await api.post('/inquiries', {
      name: 'IT Guest',
      text: 'No email at all',
    });
    expect(noEmail.status).toBe(201);
  });

  it('staff can answer a real inquiry, which then shows up answered with the reply attached', async () => {
    const create = await api.post('/inquiries', {
      name: 'IT Guest',
      text: `IT test to answer ${Date.now()}`,
    });
    const inquiryId = create.data.data.inquiry_id;

    const answer = await api.patch(
      `/inquiries/${inquiryId}/answer`,
      { reply: 'Yes, that is possible.' },
      { headers: authHeader(fd.accessToken) },
    );
    expect(answer.status).toBe(200);
    expect(answer.data.message).toBe('Reply sent.');
    expect(answer.data.data.status).toBe('answered');
    expect(answer.data.data.reply).toBe('Yes, that is possible.');
    expect(answer.data.data.answered_by).toBe(fd.userId);

    const list = await api.get('/inquiries?status=answered', {
      headers: authHeader(bo.accessToken),
    });
    expect(list.data.data.some((i: any) => i.inquiry_id === inquiryId)).toBe(true);
  });

  it('returns a clean 404 answering an inquiry that does not exist', async () => {
    const res = await api.patch(
      '/inquiries/00000000-0000-0000-0000-000000000000/answer',
      { reply: 'x' },
      { headers: authHeader(fd.accessToken) },
    );
    expect(res.status).toBe(404);
  });

  it('rejects a Pet Owner from listing or answering inquiries (staff only)', async () => {
    const list = await api.get('/inquiries', { headers: authHeader(po.accessToken) });
    expect(list.status).toBe(403);

    const answer = await api.patch(
      '/inquiries/00000000-0000-0000-0000-000000000000/answer',
      { reply: 'x' },
      { headers: authHeader(po.accessToken) },
    );
    expect(answer.status).toBe(403);
  });

  it('any authenticated role, including Pet Owner, can mark an inquiry as notified', async () => {
    const create = await api.post('/inquiries', {
      name: 'IT Guest',
      text: `IT test notified ${Date.now()}`,
    });
    const inquiryId = create.data.data.inquiry_id;

    const res = await api.patch(
      '/inquiries/notified',
      { inquiry_ids: [inquiryId] },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
  });

  // GAP FOUND via this test, confirmed and logged in backlog.md item 3:
  // markInquiriesNotified does .update(...).in('inquiry_id', ids) with no
  // row-count check -- reports success even when nothing actually
  // matched, same silent-success-on-0-rows class already confirmed
  // elsewhere in this codebase. Documents the real behavior, not an
  // idealized 404.
  it('reports success even when every given inquiry_id is fake (silent-success-on-0-rows, pre-existing, documented separately)', async () => {
    const res = await api.patch(
      '/inquiries/notified',
      { inquiry_ids: ['00000000-0000-0000-0000-000000000000'] },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
  });
});
