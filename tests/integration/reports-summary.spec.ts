import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestAccount,
  loadSharedAccount,
} from './helpers/test-client';

// Covers GET /reports/summary (apps/api/src/reports.controller.ts).
// Generate Reports (SummaryReportsPage.jsx) used to compute every one of
// its numbers client-side from whatever bookings/inventory the FE happened
// to already have fetched -- never verified against the database. Each
// number now comes from the service that actually owns that data
// (booking/billing/qr-tracking/inventory), orchestrated here via parallel
// firstValueFrom calls. Manager/Business Owner only.
//
// Assertions here check real structural invariants (shape, internal
// consistency of the numbers against each other) rather than exact counts
// -- the real underlying data keeps changing from the rest of this suite
// and from real usage, so a fixed expected total would be flaky by
// construction, not a meaningful check.
describe('Generate Reports summary', () => {
  let bo: TestAccount;
  let fd: TestAccount;

  beforeAll(async () => {
    bo = loadSharedAccount('bo');
    fd = await createTestAccount('reports-fd', 2);
  });

  function expectFullShape(data: any) {
    expect(data.success).toBe(true);
    expect(data.range.from).toBeTruthy();
    expect(data.range.to).toBeTruthy();
    for (const key of ['bookings', 'cash', 'operations', 'inventory']) {
      expect(data[key]).toBeDefined();
      expect(data[key].success).toBe(true);
    }
    expect(typeof data.waivers_pending).toBe('number');

    const b = data.bookings;
    expect(typeof b.total_bookings).toBe('number');
    expect(typeof b.by_status).toBe('object');
    expect(typeof b.by_service_type).toBe('object');
    expect(typeof b.completion_rate).toBe('number');
    expect(typeof b.cancellation_rate).toBe('number');
    expect(typeof b.new_customers).toBe('number');
    expect(typeof b.trend).toBe('object');

    expect(typeof data.cash.cash_in).toBe('number');
    expect(typeof data.cash.variance).toBe('number');
    expect(typeof data.cash.tally_count).toBe('number');

    expect(typeof data.operations.avg_rating).toBe('number');
    expect(typeof data.operations.sop_compliance_by_role).toBe('object');
    expect(typeof data.operations.inquiries_answered_rate).toBe('number');

    expect(typeof data.inventory.low_stock_count).toBe('number');
    expect(typeof data.inventory.awaiting_delivery_count).toBe('number');
  }

  it.each(['week', 'month', 'lastMonth', 'all'])(
    'returns the full real summary shape for period=%s',
    async (period) => {
      const res = await api.get(`/reports/summary?period=${period}`, {
        headers: authHeader(bo.accessToken),
      });
      expect(res.status).toBe(200);
      expect(res.data.period).toBe(period);
      expectFullShape(res.data);
    },
  );

  it('defaults to period=month when no period is given', async () => {
    const res = await api.get('/reports/summary', {
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.period).toBe('month');
  });

  it('falls back to period=month for an invalid period value, rather than erroring', async () => {
    const res = await api.get('/reports/summary?period=not-a-real-period', {
      headers: authHeader(bo.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.period).toBe('month');
  });

  it('the bookings trend breakdown sums to the same total as total_bookings (period=all)', async () => {
    const res = await api.get('/reports/summary?period=all', {
      headers: authHeader(bo.accessToken),
    });
    const { total_bookings, trend } = res.data.bookings;
    const trendSum = Object.values(trend as Record<string, number>).reduce(
      (sum, n) => sum + n,
      0,
    );
    expect(trendSum).toBe(total_bookings);
  });

  it('by_status and by_service_type counts each sum to total_bookings (period=all)', async () => {
    const res = await api.get('/reports/summary?period=all', {
      headers: authHeader(bo.accessToken),
    });
    const { total_bookings, by_status, by_service_type } = res.data.bookings;
    const statusSum = Object.values(by_status as Record<string, number>).reduce(
      (s, n) => s + n,
      0,
    );
    const serviceSum = Object.values(by_service_type as Record<string, number>).reduce(
      (s, n) => s + n,
      0,
    );
    expect(statusSum).toBe(total_bookings);
    expect(serviceSum).toBe(total_bookings);
  });

  it('rejects a Front Desk account (Manager/Business Owner only)', async () => {
    const res = await api.get('/reports/summary', {
      headers: authHeader(fd.accessToken),
    });
    expect(res.status).toBe(403);
  });
});
