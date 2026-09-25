// Runs once before the whole integration suite (Jest globalSetup — a separate
// process, so plain JS/CommonJS, no ts-jest transform involved). Creates ONE
// shared Business Owner and Pet Owner account and writes their tokens to an
// OS-temp file, so every spec file's beforeAll can reuse them via
// loadSharedAccount() instead of calling /auth/signup + /auth/login again.
//
// Why this matters: /auth/login is rate-limited to 10 requests/60s per IP
// (apps/api/src/auth/auth.controller.ts). Every spec file creating its own
// fresh accounts adds up fast across a whole suite run and collides with the
// dedicated rate-limiting test, which deliberately exhausts that same bucket.
// Sharing accounts keeps total login-call volume to exactly 2 for the run.
const axios = require('axios');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE_URL = 'http://localhost:3000/api';
const SHARED_ACCOUNTS_FILE = path.join(os.tmpdir(), 'capstone-integration-accounts.json');

async function createAccount(rolePrefix, roleId) {
  const email = `it-shared-${rolePrefix}-${Date.now()}@mailinator.com`;
  const password = 'TestPass123!';

  const signupRes = await axios.post(`${BASE_URL}/auth/signup`, {
    email,
    password,
    name: `Integration Shared ${rolePrefix}`,
    role_id: roleId,
  }, { validateStatus: () => true });
  if (!signupRes.data?.success) {
    throw new Error(`Global setup: failed to create shared account (${rolePrefix}): ${JSON.stringify(signupRes.data)}`);
  }

  const loginRes = await axios.post(`${BASE_URL}/auth/login`, { email, password }, { validateStatus: () => true });
  const accessToken = loginRes.data?.data?.access_token;
  const userId = loginRes.data?.data?.user?.user_id;
  if (!accessToken || !userId) {
    throw new Error(`Global setup: failed to log in shared account (${rolePrefix}): ${JSON.stringify(loginRes.data)}`);
  }

  return { email, password, userId, accessToken };
}

module.exports = async function globalSetup() {
  const bo = await createAccount('bo', 1);
  const po = await createAccount('po', 4);
  fs.writeFileSync(SHARED_ACCOUNTS_FILE, JSON.stringify({ bo, po }), 'utf-8');
};

module.exports.SHARED_ACCOUNTS_FILE = SHARED_ACCOUNTS_FILE;
