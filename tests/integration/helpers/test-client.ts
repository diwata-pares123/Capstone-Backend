import axios from 'axios';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const SHARED_ACCOUNTS_FILE = path.join(os.tmpdir(), 'capstone-integration-accounts.json');

// These tests hit the real running Gateway (docker compose stack), the same
// way every curl test this session did — no mocks, real Supabase-backed
// accounts and data. Docker must be running (`docker compose up -d`) before
// `npm run test:integration`.
export const BASE_URL = 'http://localhost:3000/api';

// Never throws on non-2xx — every test asserts on `res.status`/`res.data`
// directly, matching how every curl test this session inspected raw responses.
export const api = axios.create({
  baseURL: BASE_URL,
  validateStatus: () => true,
});

export function authHeader(token: string) {
  return { Authorization: `Bearer ${token}` };
}

// Role IDs, per RolesGuard convention used throughout this codebase.
export const ROLE = {
  BUSINESS_OWNER: 1,
  FRONT_DESK: 2,
  ATTENDANT: 3,
  PET_OWNER: 4,
} as const;

let counter = 0;
// Guarantees a unique email per call even when several accounts are created
// within the same millisecond (Date.now() alone can collide under --runInBand
// when a test file creates multiple accounts back-to-back).
function uniqueSuffix(): string {
  counter += 1;
  return `${Date.now()}-${counter}`;
}

export interface TestAccount {
  email: string;
  password: string;
  userId: string;
  accessToken: string;
}

// Creates a real, disposable Supabase-backed account via the actual signup
// endpoint (never manufactured by writing DB rows directly), then logs in to
// get a real access token. Matches the manual account-creation pattern used
// throughout this session's curl testing.
export async function createTestAccount(rolePrefix: string, roleId: number): Promise<TestAccount> {
  const email = `it-${rolePrefix}-${uniqueSuffix()}@mailinator.com`;
  const password = 'TestPass123!';

  const signupRes = await api.post('/auth/signup', {
    email,
    password,
    name: `Integration Test ${rolePrefix}`,
    role_id: roleId,
  });
  if (!signupRes.data?.success) {
    throw new Error(`Failed to create test account (${rolePrefix}): ${JSON.stringify(signupRes.data)}`);
  }

  const loginRes = await api.post('/auth/login', { email, password });
  const accessToken = loginRes.data?.data?.access_token;
  const userId = loginRes.data?.data?.user?.user_id;
  if (!accessToken || !userId) {
    throw new Error(`Failed to log in test account (${rolePrefix}): ${JSON.stringify(loginRes.data)}`);
  }

  return { email, password, userId, accessToken };
}

// Reads the shared Business Owner / Pet Owner account created once by
// global-setup.js, instead of creating a fresh account per spec file. Keeps
// this suite's total /auth/login volume low enough to not collide with the
// login endpoint's own 10-req/60s rate limit (see rate-limiting.spec.ts,
// which deliberately exhausts that same bucket).
export function loadSharedAccount(role: 'bo' | 'po'): TestAccount {
  const raw = fs.readFileSync(SHARED_ACCOUNTS_FILE, 'utf-8');
  const accounts = JSON.parse(raw);
  return accounts[role];
}

// Registers a real inventory item (Business Owner only) with a given stock
// level, via the real endpoint — never by inserting a DB row directly.
export async function registerTestItem(boToken: string, stockQuantity: number): Promise<string> {
  const res = await api.post(
    '/inventory',
    {
      barcode: `it-${uniqueSuffix()}`,
      item_name: `Integration Test Item ${uniqueSuffix()}`,
      category: 'consumables',
      stock_quantity: stockQuantity,
      reorder_level: 1,
      unit_price: 10,
    },
    { headers: authHeader(boToken) },
  );
  if (!res.data?.success) throw new Error(`Failed to register test item: ${JSON.stringify(res.data)}`);
  return res.data.item_id;
}

// booking.bookings has a real "unique_booking_slot" constraint (one booking
// per exact date+time+service_type, system-wide — not scoped per pet/owner).
// A hardcoded literal date collides with leftover data the moment the suite
// is run a second time. Randomizing across a wide range keeps collisions
// negligible across repeated runs, the same fix already applied to test
// account emails via uniqueSuffix().
// GAP FIX: the original 9-fixed-hourly-slots x ~3000-day range (27,000
// combinations) started producing genuine random collisions today after
// enough cumulative real bookings from repeated full-suite runs — this is
// not a bug in any single test, it's this helper's own space being too
// small now. submitBooking doesn't validate time_slot against a fixed
// list (confirmed by reading booking.service.ts — it inserts whatever
// string is given directly as appointment_time), so widening to random
// minutes within business hours instead of 9 fixed hours is safe and
// pushes the combination space from 27,000 into the tens of millions.
export function uniqueBookingSlot(): { date: string; time: string } {
  const daysOut = 60 + Math.floor(Math.random() * 10000);
  const date = new Date();
  date.setDate(date.getDate() + daysOut);
  const hour = 9 + Math.floor(Math.random() * 9); // 9:00-17:59
  const minute = Math.floor(Math.random() * 60);
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { date: date.toISOString().slice(0, 10), time };
}

// Since accounts are now shared across spec files (see loadSharedAccount),
// the Pet Owner's cart persists across the whole suite run — any test that
// checks out needs a cart containing exactly its own item, not whatever an
// earlier file left behind (which may since be out of stock and fail the
// whole checkout for unrelated reasons). Call this before adding a test's
// own item whenever the test's correctness depends on cart contents.
export async function clearCart(poToken: string): Promise<void> {
  const res = await api.get('/shop/cart', { headers: authHeader(poToken) });
  const items: any[] = res.data?.data || [];
  for (const item of items) {
    await api.delete(`/shop/cart/${item.item_id}`, { headers: authHeader(poToken) });
  }
}

export async function createTestPet(poToken: string): Promise<string> {
  const res = await api.post(
    '/qr-tracking/core/pets',
    { name: `IT-Pet-${uniqueSuffix()}`, species: 'Dog', weight: 10 },
    { headers: authHeader(poToken) },
  );
  if (!res.data?.success) throw new Error(`Failed to create test pet: ${JSON.stringify(res.data)}`);
  return res.data.pet_id;
}
