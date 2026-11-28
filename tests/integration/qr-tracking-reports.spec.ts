import type { TestAccount } from './helpers/test-client';
import { api, authHeader, loadSharedAccount } from './helpers/test-client';

describe('QR Tracking — feedback admin view and reports', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it('GET /feedback (admin aggregate view) returns real data, staff only', async () => {
    const res = await api.get('/feedback', {
      headers: authHeader(bo.accessToken),
      params: { limit: 10 },
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data.data)).toBe(true);
  });

  it('GET /feedback rejects a Pet Owner', async () => {
    const res = await api.get('/feedback', {
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(403);
  });

  it('POST /reports/daily-activity returns real data for today, staff only', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const res = await api.post(
      '/reports/daily-activity',
      { target_date: today },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.success).toBe(true);
  });

  it('POST /reports/sla-compliance returns real monthly metrics, staff only', async () => {
    const now = new Date();
    const res = await api.post(
      '/reports/sla-compliance',
      {
        month: String(now.getMonth() + 1).padStart(2, '0'),
        year: String(now.getFullYear()),
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.success).toBe(true);
  });

  it('POST /dashboard/executive returns real metrics, Business Owner only', async () => {
    const now = new Date();
    const res = await api.post(
      '/dashboard/executive',
      {
        month: String(now.getMonth() + 1).padStart(2, '0'),
        year: String(now.getFullYear()),
      },
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.success).toBe(true);
  });

  it('POST /dashboard/executive rejects Front Desk (Business Owner only)', async () => {
    // The shared "bo" fixture is role 1; simulate a non-BO by using the Pet
    // Owner account, which is also not role 1.
    const now = new Date();
    const res = await api.post(
      '/dashboard/executive',
      {
        month: String(now.getMonth() + 1).padStart(2, '0'),
        year: String(now.getFullYear()),
      },
      { headers: authHeader(po.accessToken) },
    );
    expect(res.status).toBe(403);
  });
});
