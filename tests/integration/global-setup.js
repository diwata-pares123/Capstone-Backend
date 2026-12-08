// Runs once before the whole integration suite (Jest globalSetup — a separate
// process, so plain JS/CommonJS, no ts-jest transform involved). Creates ONE
// shared account per role and writes their tokens to an OS-temp file, so
// every spec file's beforeAll can reuse them via loadSharedAccount() instead
// of calling /auth/signup + /auth/login again.
//
// Why this matters: /auth/login is rate-limited to 10 requests/60s per IP
// (apps/api/src/auth/auth.controller.ts). Every spec file creating its own
// fresh accounts adds up fast across a whole suite run and collides with the
// dedicated rate-limiting test, which deliberately exhausts that same bucket
// — but that spec (zz-rate-limiting.spec.ts) runs last alphabetically and
// fires its own 13 requests regardless, well past this file's 60s window, so
// a few more logins here don't change its outcome.
// GAP FIX: test-client.ts's loadSharedAccount() already declared 'fd',
// 'groomer' and 'mgr' as valid keys (TestAccount's own type signature), but
// this file only ever wrote 'bo'/'po' -- any spec calling loadSharedAccount
// with one of those three got `undefined` and crashed on the next property
// access. Filling in the three missing roles instead of leaving the type
// promise half-kept.
const axios = require('axios');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
const { createClient } = require('@supabase/supabase-js');

const BASE_URL = 'http://localhost:3000/api';
const SHARED_ACCOUNTS_FILE = path.join(os.tmpdir(), 'capstone-integration-accounts.json');

// GAP FIX (found running this exact suite live): /auth/signup always forces
// role_id = 4 regardless of what's requested — a deliberate security fix
// (self-signup can never grant Business Owner), already documented and
// verified elsewhere in this project's own test coverage. This helper asked
// for role_id 1 and never got it, which means every "bo" account this
// global-setup ever created was secretly a Pet Owner — the whole suite only
// ever looked healthy because a manually-promoted account from outside this
// script happened to still be sitting in the shared-accounts file. Promoting
// via the admin client after signup, same as how every other role
// assignment in this codebase bypasses that same self-signup guard.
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

  if (roleId !== 4) {
    const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const { error } = await admin.schema('core').from('users').update({ role_id: roleId }).eq('user_id', userId);
    if (error) throw new Error(`Global setup: failed to promote shared account (${rolePrefix}) to role_id ${roleId}: ${error.message}`);
  }

  return { email, password, userId, accessToken };
}

module.exports = async function globalSetup() {
  const bo = await createAccount('bo', 1);
  const po = await createAccount('po', 4);
  const fd = await createAccount('fd', 2);
  const groomer = await createAccount('groomer', 3);
  const mgr = await createAccount('mgr', 5);
  fs.writeFileSync(
    SHARED_ACCOUNTS_FILE,
    JSON.stringify({ bo, po, fd, groomer, mgr }),
    'utf-8',
  );
};

module.exports.SHARED_ACCOUNTS_FILE = SHARED_ACCOUNTS_FILE;
