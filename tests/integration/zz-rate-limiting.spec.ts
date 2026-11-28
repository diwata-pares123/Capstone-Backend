import { api } from './helpers/test-client';

// Covers apps/api/src/guards/custom-throttler.guard.ts and the tighter
// @Throttle({default:{limit:10, ttl:60000}}) on /auth/login specifically.
// Unauthenticated requests are bucketed by IP, and every request in this test
// comes from the same test-runner IP, so they share one bucket.
describe('Rate limiting', () => {
  it("blocks with 429 after exceeding the login endpoint's request limit", async () => {
    const responses = [];
    for (let i = 0; i < 13; i++) {
      responses.push(
        await api.post('/auth/login', {
          email: 'rate-limit-probe@mailinator.com',
          password: 'wrong-password',
        }),
      );
    }

    const statuses = responses.map((r) => r.status);
    expect(statuses).toContain(429);

    const throttled = responses.find((r) => r.status === 429);
    expect(throttled?.data.error_code).toBe('RATE_LIMITED');
    expect(throttled?.data.retryable).toBe(true);
  });
});
