// One-off provisioning script for the Photo AI Check worker's dedicated
// Front Desk service account (D3 / option A from the shared feature plan).
// Run once: node scripts/provision-photo-check-worker.js
// Prints the account's email and refresh_token to stdout only -- never
// commits them. Delete this output from your terminal scrollback after
// copying PHOTO_CHECK_REFRESH_TOKEN into Capstone-AI's .env.
const axios = require('axios');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { createClient } = require('@supabase/supabase-js');

const BASE_URL = 'http://localhost:3000/api';
const EMAIL = 'photo-check-worker@mailinator.com';
const PASSWORD = `PcWorker${Date.now()}!A9`;

async function main() {
  const signupRes = await axios.post(`${BASE_URL}/auth/signup`, {
    email: EMAIL,
    password: PASSWORD,
    name: 'Photo Check Worker (service account)',
    role_id: 4,
  }, { validateStatus: () => true });

  if (!signupRes.data?.success) {
    console.error('Signup failed (account may already exist):', JSON.stringify(signupRes.data));
    process.exit(1);
  }

  const loginRes = await axios.post(`${BASE_URL}/auth/login`, { email: EMAIL, password: PASSWORD }, { validateStatus: () => true });
  const userId = loginRes.data?.data?.user?.user_id;
  const refreshToken = loginRes.data?.data?.refresh_token;
  if (!userId || !refreshToken) {
    console.error('Login failed:', JSON.stringify(loginRes.data));
    process.exit(1);
  }

  const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { error } = await admin.schema('core').from('users').update({ role_id: 2 }).eq('user_id', userId);
  if (error) {
    console.error('Promotion to Front Desk failed:', error.message);
    process.exit(1);
  }

  console.log('Worker account provisioned.');
  console.log('user_id:', userId);
  console.log('email:', EMAIL);
  console.log('PHOTO_CHECK_REFRESH_TOKEN=' + refreshToken);
}

main();
