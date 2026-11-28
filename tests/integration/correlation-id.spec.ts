import { api } from './helpers/test-client';

// Covers apps/api/src/interceptors/correlation-id.interceptor.ts. Built as
// plain middleware (not a NestJS interceptor) specifically so it still
// fires for requests a Guard rejects before reaching the controller — that
// distinction is the actual bug this suite exists to catch a regression of.
describe('Correlation ID', () => {
  it('generates a fresh ID and returns it in the response header when the caller sends none', async () => {
    const res = await api.get('/shop/products', { params: { page_size: 1 } });
    expect(res.status).toBe(200);
    expect(res.headers['x-correlation-id']).toBeDefined();
    expect(res.headers['x-correlation-id'].length).toBeGreaterThan(10);
  });

  it('echoes back a caller-provided correlation ID exactly, instead of generating a new one', async () => {
    const myId = `test-trace-${Date.now()}`;
    const res = await api.get('/shop/products', {
      params: { page_size: 1 },
      headers: { 'X-Correlation-Id': myId },
    });
    expect(res.status).toBe(200);
    expect(res.headers['x-correlation-id']).toBe(myId);
  });

  it('two concurrent requests with no header each get their own distinct ID', async () => {
    const [res1, res2] = await Promise.all([
      api.get('/shop/products', { params: { page_size: 1 } }),
      api.get('/shop/products', { params: { page_size: 1 } }),
    ]);
    expect(res1.headers['x-correlation-id']).toBeDefined();
    expect(res2.headers['x-correlation-id']).toBeDefined();
    expect(res1.headers['x-correlation-id']).not.toBe(
      res2.headers['x-correlation-id'],
    );
  });

  it('is still present even when a Guard rejects the request before it reaches the controller', async () => {
    // This is the actual regression this file exists to catch: an
    // interceptor-based design would miss this case entirely, since Nest
    // runs Guards before Interceptors — RolesGuard rejects this
    // unauthenticated request before an interceptor would ever run.
    const myId = `guard-rejection-${Date.now()}`;
    const res = await api.get('/auth/me', {
      headers: { 'X-Correlation-Id': myId },
    });
    expect(res.status).toBe(401);
    expect(res.headers['x-correlation-id']).toBe(myId);
  });
});
