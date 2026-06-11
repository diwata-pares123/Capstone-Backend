// apps/api/src/common/supabase.factory.ts
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export class SupabaseFactory {
  // Admin Client: Bypasses RLS (Strictly for Auth & System tasks)
  static createAdminClient(): SupabaseClient {
    return createClient(
      process.env.SUPABASE_URL || '',
      process.env.SUPABASE_SERVICE_ROLE_KEY || '',
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
    );
  }

  // User Client: Enforces RLS perfectly (For all standard CRUD modules)
  static createUserClient(accessToken: string): SupabaseClient {
    return createClient(
      process.env.SUPABASE_URL || '',
      process.env.SUPABASE_ANON_KEY || '',
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      }
    );
  }
}