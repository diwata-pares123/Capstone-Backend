import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  loadSharedAccount,
} from './helpers/test-client';

// Covers GET/PATCH/DELETE /sop/items[...] (apps/api/src/sop.controller.ts,
// apps/qr-tracking/src/qr-tracking.service.ts's listSopItems/createSopItem/
// updateSopItem/deactivateSopItem) and the existing mark/unmark-complete
// routes against a real, newly-created item. Checklist items used to be
// hardcoded in the FE (SOP_ITEMS) with no backing resource -- Manager/
// Business Owner now have real add/edit/remove endpoints; soft-deleted
// (is_active=false) rather than hard-deleted so past compliance history
// keeps showing the item's own text/shift.
describe('SOP checklist items', () => {
  let bo: TestAccount;
  let mgr: TestAccount;
  let fd: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    mgr = await createTestAccount('sop-mgr', 5);
    fd = await createTestAccount('sop-fd', 2);
  });

  it('Manager/Business Owner can add, edit, and soft-delete a checklist item', async () => {
    const create = await api.patch(
      '/sop/items',
      { role: 'frontdesk', shift: 'Opening', text: 'IT test: count the till' },
      { headers: authHeader(mgr.accessToken) },
    );
    expect(create.status).toBe(200);
    expect(create.data.success).toBe(true);
    expect(create.data.message).toBe('Task added.');
    const item = create.data.data;
    expect(item.role).toBe('frontdesk');
    expect(item.shift).toBe('Opening');
    expect(item.text).toBe('IT test: count the till');
    expect(item.is_active).toBe(true);

    const listed = await api.get('/sop/items?role=frontdesk', {
      headers: authHeader(bo.accessToken),
    });
    expect(listed.data.data.some((i: any) => i.item_id === item.item_id)).toBe(true);

    const update = await api.patch(
      `/sop/items/${item.item_id}`,
      { text: 'IT test: count the till (edited)' },
      { headers: authHeader(bo.accessToken) },
    );
    expect(update.status).toBe(200);
    expect(update.data.data.text).toBe('IT test: count the till (edited)');
    expect(update.data.message).toBe('Task updated.');

    const remove = await api.delete(`/sop/items/${item.item_id}`, {
      headers: authHeader(bo.accessToken),
    });
    expect(remove.status).toBe(200);
    expect(remove.data.message).toBe('Task removed.');

    const listedAfter = await api.get('/sop/items?role=frontdesk', {
      headers: authHeader(bo.accessToken),
    });
    expect(listedAfter.data.data.some((i: any) => i.item_id === item.item_id)).toBe(false);
  });

  it('rejects Front Desk from creating, editing, or removing a checklist item (Manager/Business Owner only)', async () => {
    const create = await api.patch(
      '/sop/items',
      { role: 'frontdesk', shift: 'Opening', text: 'Should never be created' },
      { headers: authHeader(fd.accessToken) },
    );
    expect(create.status).toBe(403);

    const update = await api.patch(
      '/sop/items/fd-1',
      { text: 'Should never apply' },
      { headers: authHeader(fd.accessToken) },
    );
    expect(update.status).toBe(403);

    const remove = await api.delete('/sop/items/fd-1', {
      headers: authHeader(fd.accessToken),
    });
    expect(remove.status).toBe(403);
  });

  it('rejects an invalid role or shift on create', async () => {
    const badRole = await api.patch(
      '/sop/items',
      { role: 'not-a-real-role', shift: 'Opening', text: 'x' },
      { headers: authHeader(mgr.accessToken) },
    );
    expect(badRole.status).toBe(400);

    const badShift = await api.patch(
      '/sop/items',
      { role: 'frontdesk', shift: 'Midnight', text: 'x' },
      { headers: authHeader(mgr.accessToken) },
    );
    expect(badShift.status).toBe(400);
  });

  it('returns a clean 404 editing or removing a checklist item that does not exist', async () => {
    const update = await api.patch(
      '/sop/items/does-not-exist-123',
      { text: 'x' },
      { headers: authHeader(mgr.accessToken) },
    );
    expect(update.status).toBe(404);

    const remove = await api.delete('/sop/items/does-not-exist-123', {
      headers: authHeader(mgr.accessToken),
    });
    expect(remove.status).toBe(404);
  });

  it('Front Desk can mark and unmark a real checklist item complete, reflected in the completions list', async () => {
    const create = await api.patch(
      '/sop/items',
      { role: 'frontdesk', shift: 'Opening', text: 'IT test: mark/unmark' },
      { headers: authHeader(mgr.accessToken) },
    );
    const itemId = create.data.data.item_id;

    const mark = await api.patch(
      `/sop/${itemId}/complete`,
      {},
      { headers: authHeader(fd.accessToken) },
    );
    expect(mark.status).toBe(200);
    expect(mark.data.success).toBe(true);

    const completions = await api.get('/sop/completions', {
      headers: authHeader(bo.accessToken),
    });
    expect(
      completions.data.data.some((c: any) => c.item_id === itemId),
    ).toBe(true);

    const unmark = await api.delete(`/sop/${itemId}/complete`, {
      headers: authHeader(fd.accessToken),
    });
    expect(unmark.status).toBe(200);

    const completionsAfter = await api.get('/sop/completions', {
      headers: authHeader(bo.accessToken),
    });
    expect(
      completionsAfter.data.data.some((c: any) => c.item_id === itemId),
    ).toBe(false);

    // Cleanup -- soft-delete the item this test created.
    await api.delete(`/sop/items/${itemId}`, {
      headers: authHeader(mgr.accessToken),
    });
  });

  it('rejects a Pet Owner from reading checklist items or completions', async () => {
    const po = await createTestAccount('sop-po', 4);
    const items = await api.get('/sop/items', {
      headers: authHeader(po.accessToken),
    });
    expect(items.status).toBe(403);

    const completions = await api.get('/sop/completions', {
      headers: authHeader(po.accessToken),
    });
    expect(completions.status).toBe(403);
  });
});
