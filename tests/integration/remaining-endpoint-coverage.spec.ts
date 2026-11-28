import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  loadSharedAccount,
  ROLE,
} from './helpers/test-client';

// Closes the 4 endpoints that were previously either untested or only
// exercised indirectly as test fixtures with no dedicated assertions.
describe('Remaining endpoint coverage', () => {
  let bo: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
  });

  describe('GET / (root health check)', () => {
    it('returns real service info with no auth required', async () => {
      const res = await api.get('/');
      expect(res.status).toBe(200);
      expect(res.data.service).toBeDefined();
      expect(res.data.version).toBeDefined();
    });
  });

  describe('POST /inventory/report/usage', () => {
    it('returns real aggregated usage data for the current month, staff only', async () => {
      const now = new Date();
      const res = await api.post(
        '/inventory/report/usage',
        {
          month: String(now.getMonth() + 1).padStart(2, '0'),
          year: String(now.getFullYear()),
        },
        { headers: authHeader(bo.accessToken) },
      );
      expect(res.status).toBe(201);
      expect(res.data.success).toBe(true);
      expect(Array.isArray(res.data.data)).toBe(true);
    });

    it('rejects a Pet Owner (Business Owner / Front Desk only)', async () => {
      const po = loadSharedAccount('po');
      const res = await api.post(
        '/inventory/report/usage',
        { month: '01', year: '2026' },
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(403);
    });
  });

  describe('POST /auth/signup', () => {
    it('creates a real account with the exact documented response shape', async () => {
      const email = `it-signup-dedicated-${Date.now()}@mailinator.com`;
      const res = await api.post('/auth/signup', {
        email,
        password: 'TestPass123!',
        name: 'Dedicated Signup Test',
        role_id: ROLE.PET_OWNER,
      });
      expect(res.status).toBe(201);
      expect(res.data.success).toBe(true);
      expect(res.data.data.user_id).toBeDefined();
      expect(res.data.data.role_id).toBe(ROLE.PET_OWNER);
    });

    it('rejects signing up with an email that is already registered', async () => {
      const email = `it-signup-dup-${Date.now()}@mailinator.com`;
      const first = await api.post('/auth/signup', {
        email,
        password: 'TestPass123!',
        name: 'First Signup',
        role_id: ROLE.PET_OWNER,
      });
      expect(first.status).toBe(201);

      const second = await api.post('/auth/signup', {
        email,
        password: 'TestPass123!',
        name: 'Duplicate Signup',
        role_id: ROLE.PET_OWNER,
      });
      expect(second.status).toBe(400);
      expect(second.data.message).toMatch(/already been registered/i);
    });
  });

  describe('POST /qr-tracking/core/pets', () => {
    it('creates a real pet profile with the exact documented response shape', async () => {
      const po = loadSharedAccount('po');
      const res = await api.post(
        '/qr-tracking/core/pets',
        { name: `Coverage-Test-Pet-${Date.now()}`, species: 'Dog', weight: 12 },
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(201);
      expect(res.data.success).toBe(true);
      expect(res.data.pet_id).toBeDefined();
      expect(res.data.message).toBe('Pet profile created successfully.');
    });

    it('rejects a pet profile with no species — now caught by ValidationPipe before the service layer', async () => {
      const po = loadSharedAccount('po');
      const res = await api.post(
        '/qr-tracking/core/pets',
        { name: 'No Species Pet', weight: 10 },
        { headers: authHeader(po.accessToken) },
      );
      expect(res.status).toBe(400);
      expect(res.data.message).toEqual(
        expect.arrayContaining([expect.stringMatching(/species/i)]),
      );
    });
  });
});
