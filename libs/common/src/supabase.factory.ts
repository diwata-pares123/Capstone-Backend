// apps/api/src/common/supabase.factory.ts
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';

// GAP FIX: client.auth.getUser() can fail two genuinely different ways that
// were previously collapsed into the same "invalid token" 401 everywhere it
// was called — found via real sustained-load testing (Node's raw
// `TypeError: fetch failed` on a transient network blip to Supabase reached
// the global filter as an unhandled exception, meaning it was never even
// caught as a returned `{error}` to distinguish from a genuinely invalid
// token). This helper separates them: a thrown/network-layer failure gets
// one short retry, then a real 503 the client should retry — never a
// misleading, non-retryable 401 for a session that was never actually
// invalid. A cleanly *returned* `{error}` (no throw) is Supabase's own
// genuine "invalid token" answer and is still a real 401, unchanged.
export async function verifySupabaseUser(adminClient: SupabaseClient, token: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data: { user }, error } = await adminClient.auth.getUser(token);
      if (error || !user) throw new UnauthorizedException('Invalid or expired token');
      return user;
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
      throw new ServiceUnavailableException('Authentication service temporarily unavailable. Please try again.');
    }
  }
  // Unreachable — the loop above always returns or throws — but TypeScript
  // can't prove that statically, so this satisfies the return type.
  throw new ServiceUnavailableException('Authentication service temporarily unavailable. Please try again.');
}

// GAP FIX: same fix as verifySupabaseUser above, for the microservices
// (booking, qr-tracking), which throw RpcException rather than a NestJS
// HttpException — the two runtimes need different exception classes for
// the same underlying error, so this is a parallel helper, not a
// duplicate of the logic. Also fixes a second, worse bug found while
// applying this: qr-tracking.service.ts's logActivity never checked the
// result of client.auth.getUser() at all — a failed check there didn't
// throw anything, it silently inserted an activity log with
// logged_by: undefined. This helper always either returns a real user or
// throws; there's no way to call it and get a falsy user back silently.
export async function verifySupabaseUserRpc(client: SupabaseClient, token?: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data: { user }, error } = await client.auth.getUser(token);
      if (error || !user) {
        throw new RpcException({ statusCode: 401, message: 'Invalid or expired authentication session.' });
      }
      return user;
    } catch (err) {
      if (err instanceof RpcException) throw err;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
      throw new RpcException({ statusCode: 503, message: 'Authentication service temporarily unavailable. Please try again.' });
    }
  }
  throw new RpcException({ statusCode: 503, message: 'Authentication service temporarily unavailable. Please try again.' });
}

// Verifies a plain-text password belongs to the given email, without
// signing in as that user on any shared/singleton client — same
// reasoning as auth.service.ts's changePassword fix: signInWithPassword()
// overwrites a client's internal session, so this always uses a fresh,
// throwaway admin client that's discarded right after. Used for
// re-authorizing a sensitive mutation (e.g. inventory register/restock)
// within the same request that performs it — this replaces a
// frontend-only PIN that any direct API caller could simply skip.
// Returns quietly on success; throws RpcException(401) on a wrong
// password, matching changePassword's own 401 for the same failure.
export async function verifyUserPassword(email: string, password: string): Promise<void> {
  const throwaway = SupabaseFactory.createAdminClient();
  const { error } = await throwaway.auth.signInWithPassword({ email, password });
  if (error) {
    throw new RpcException({ statusCode: 401, message: 'Incorrect password.' });
  }
}

// GAP FIX (the wider problem, deliberately deferred and now built as its
// own follow-up): verifySupabaseUser/Rpc above only protect the 7 places
// that explicitly check a token. Every other outbound call this codebase
// makes — every .insert()/.select()/.update()/.delete() across all 4
// microservices — goes through the same Supabase client and is exposed to
// the identical failure mode (a network-layer TypeError thrown uncaught,
// masked as a generic 500 by the exception filter). Fixing that per call
// site would mean touching dozens of methods across 4 files. Fixing it
// here instead — one retrying fetch implementation, injected once into
// both client factories — protects every call any client makes, with zero
// changes needed anywhere else in the codebase. A transient blip is
// silently absorbed before Supabase's own SDK code ever sees it; a
// sustained real outage still surfaces (nothing to hide at that point),
// same masked-500 behavior as before, now just genuinely rare instead of
// the common case.
// GAP FIX: this only ever caught a THROWN fetch — a genuine hang (request
// sent, Supabase never responds, nothing throws, nothing resolves) sailed
// straight through untouched, since `await fetch(...)` just waits forever.
// Found via real Agent Layer testing: three separate 30-second ReadTimeouts
// on different endpoints, no error on the Gateway side at all — because
// there was nothing here to time the request out and retry it. Each
// attempt now gets its own AbortController-based timeout, so a hang is
// treated the same as a throw and gets the same retry treatment. Nothing
// in this codebase sets its own fetch signal (checked directly), so
// there's no existing behavior this could conflict with.
async function fetchWithRetry(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const maxAttempts = 2;
  const perAttemptTimeoutMs = 12000; // two attempts + backoff still lands well under a typical 30s client timeout
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), perAttemptTimeoutMs);
    try {
      const response = await fetch(input, { ...init, signal: controller.signal });
      clearTimeout(timeoutId);
      return response;
    } catch (err) {
      clearTimeout(timeoutId);
      if (attempt === maxAttempts - 1) throw err;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  // Unreachable — same TypeScript control-flow limitation as the helpers above.
  throw new Error('fetchWithRetry: exhausted attempts');
}

export class SupabaseFactory {
  // Admin Client: Bypasses RLS (Strictly for Auth & System tasks)
  static createAdminClient(): SupabaseClient {
    return createClient(
      process.env.SUPABASE_URL || '',
      process.env.SUPABASE_SERVICE_ROLE_KEY || '',
      {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: fetchWithRetry },
      }
    );
  }

  // User Client: Enforces RLS perfectly (For all standard CRUD modules)
  static createUserClient(accessToken: string): SupabaseClient {
    return createClient(
      process.env.SUPABASE_URL || '',
      process.env.SUPABASE_ANON_KEY || '',
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${accessToken}` }, fetch: fetchWithRetry },
      }
    );
  }
}