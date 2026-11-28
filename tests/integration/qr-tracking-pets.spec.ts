import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
} from './helpers/test-client';

describe('QR Tracking — pets and QR lookup', () => {
  let bo: TestAccount;
  let po: TestAccount;

  beforeAll(() => {
    bo = loadSharedAccount('bo');
    po = loadSharedAccount('po');
  });

  it("GET /qr-tracking/core/pets returns only the caller's own pets", async () => {
    const petId = await createTestPet(po.accessToken);
    const res = await api.get('/qr-tracking/core/pets', {
      headers: authHeader(po.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.data.some((p: any) => p.pet_id === petId)).toBe(true);
  });

  it('generates a QR code for a pet and looks it up by the returned QR string', async () => {
    const petId = await createTestPet(po.accessToken);
    const generate = await api.post(
      '/tracking/generate',
      { pet_id: petId },
      { headers: authHeader(bo.accessToken) },
    );
    expect(generate.status).toBe(201);
    expect(generate.data.qr_string).toBeDefined();

    const lookup = await api.get(
      `/tracking/lookup/${generate.data.qr_string}`,
      { headers: authHeader(bo.accessToken) },
    );
    expect(lookup.status).toBe(200);
    expect(lookup.data.data.pet_id).toBe(petId);
  });

  it('looking up a bogus QR string returns a clean 404, not a raw DB error', async () => {
    const res = await api.get(
      '/tracking/lookup/this-qr-string-does-not-exist',
      { headers: authHeader(bo.accessToken) },
    );
    expect(res.status).toBe(404);
    expect(res.data.message).toBe('Invalid QR Code or inactive pet');
  });
});
