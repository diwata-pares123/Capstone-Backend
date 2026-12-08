import type { TestAccount } from './helpers/test-client';
import {
  api,
  authHeader,
  createTestPet,
  loadSharedAccount,
} from './helpers/test-client';

// GAP FIX: GroomingNotesPanel.jsx's groomer recommendations used to live
// entirely in groomingStore.js (localStorage) — this is the real backend
// flow behind it, staff-only by design decision (Pet Owner has no route).
describe('Pet Care — grooming recommendations', () => {
  let groomer: TestAccount;
  let mgr: TestAccount;
  let po: TestAccount;
  let petId: string;

  beforeAll(async () => {
    groomer = loadSharedAccount('groomer');
    mgr = loadSharedAccount('mgr');
    po = loadSharedAccount('po');
    petId = await createTestPet(po.accessToken);
  });

  it('POST adds a recommendation, denormalizing the groomer name server-side', async () => {
    const res = await api.post(
      `/pet-care/${petId}/grooming-recommendations`,
      { text: 'Coat is matting fast, recommend a shorter trim cycle.', next_visit: '2027-01-15' },
      { headers: authHeader(groomer.accessToken) },
    );
    expect(res.status).toBe(201);
    expect(res.data.data.groomer_id).toBe(groomer.userId);
    expect(res.data.data.groomer_name).toBeTruthy();
    expect(res.data.data.next_visit).toBe('2027-01-15');
  });

  it('GET lists recommendations for the pet, newest first', async () => {
    await api.post(
      `/pet-care/${petId}/grooming-recommendations`,
      { text: 'Second recommendation.' },
      { headers: authHeader(groomer.accessToken) },
    );
    const res = await api.get(`/pet-care/${petId}/grooming-recommendations`, {
      headers: authHeader(mgr.accessToken),
    });
    expect(res.status).toBe(200);
    expect(res.data.data.length).toBeGreaterThanOrEqual(2);
    expect(res.data.data[0].text).toBe('Second recommendation.');
  });

  it('rejects a Pet Owner on both routes (staff-only)', async () => {
    const getRes = await api.get(
      `/pet-care/${petId}/grooming-recommendations`,
      { headers: authHeader(po.accessToken) },
    );
    expect(getRes.status).toBe(403);

    const postRes = await api.post(
      `/pet-care/${petId}/grooming-recommendations`,
      { text: 'should fail' },
      { headers: authHeader(po.accessToken) },
    );
    expect(postRes.status).toBe(403);
  });
});
