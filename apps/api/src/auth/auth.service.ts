// apps/api/src/auth/auth.service.ts
import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { SupabaseFactory, verifySupabaseUser } from '@app/common'; // <-- FIXED IMPORT!

const PASSWORD_RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

// Picks the real production domain over localhost when FRONTEND_URL lists
// both (local dev's own .env lists localhost first for CORS purposes) --
// an emailed reset link always needs the real site, never a dev URL.
function resolveFrontendBaseUrl(): string {
  const origins = (process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim());
  return (
    origins.find((o) => o.includes('pawsitivemakaticity.com')) ||
    origins[0] ||
    'http://localhost:5173'
  );
}

@Injectable()
export class AuthService {
  private readonly adminClient = SupabaseFactory.createAdminClient();

  // GAP FIX (security): role_id used to come straight from the client
  // with no restriction (@IsInt() only, no @IsIn — anyone unauthenticated
  // could POST role_id: 1 and get a Business Owner account). Public
  // signup is now Pet Owner only, hardcoded here, not read from body.
  // Staff accounts go through createAccountByStaff below instead.
  async signUp(body: any) {
    return this.createAccount({ ...body, role_id: 4 });
  }

  // Shared by the public Pet Owner signup and the staff-only
  // create-account endpoint — same Supabase Auth + core.users insert
  // either way, only the caller decides role_id now.
  private async createAccount(body: {
    email: string;
    password: string;
    name: string;
    role_id: number;
    contact_number?: string;
    address?: string;
    specialization?: string;
  }) {
    const { data: authData, error: authError } =
      await this.adminClient.auth.admin.createUser({
        email: body.email,
        password: body.password,
        email_confirm: true,
      });

    if (authError || !authData.user) {
      throw new HttpException(
        authError?.message || 'Registration failed',
        HttpStatus.BAD_REQUEST,
      );
    }

    // GAP FIX (write-through): previously returned only {user_id, role_id}
    // after a bare .insert() — the frontend had no way to add the new
    // account to its own local list without a full GET /auth/accounts
    // refetch. Same field selection as listAccounts below, so the FE can
    // push this response straight into its existing accounts array.
    const { data: created, error: dbError } = await this.adminClient
      .schema('core')
      .from('users')
      .insert({
        user_id: authData.user.id,
        email: body.email,
        name: body.name,
        role_id: body.role_id,
        contact_number: body.contact_number,
        address: body.address,
        specialization: body.specialization,
      })
      .select('user_id, name, email, role_id, is_active, created_at')
      .single();

    if (dbError)
      throw new HttpException(
        dbError.message,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );

    return {
      success: true,
      message: 'Account created successfully.',
      data: created,
    };
  }

  // Staff-only — Business Owner and Manager, gated in the controller.
  // Manager additionally cannot create a Business Owner account: enforced
  // here, not just hidden from MANAGEABLE_ROLES in the frontend.
  async createAccountByStaff(
    callerRoleId: number,
    body: {
      email: string;
      password: string;
      name: string;
      role_id: number;
      contact_number?: string;
      address?: string;
      specialization?: string;
    },
  ) {
    if (callerRoleId === 5 && body.role_id === 1) {
      throw new HttpException(
        'Managers cannot create Business Owner accounts.',
        HttpStatus.FORBIDDEN,
      );
    }
    return this.createAccount(body);
  }

  // Staff-only — Business Owner, Manager, Front Desk (Front Desk read-only
  // via the gateway's @Roles). Manager/Front Desk don't see Business Owner
  // accounts, matching ManagerAccountsPage.jsx's own existing filter
  // (acc.role !== 'bussowner'), enforced server-side here rather than only
  // hidden in the frontend — extended to Front Desk since it's a lower
  // privilege level than Manager and shouldn't see more than Manager does.
  async listAccounts(callerRoleId: number, search?: string) {
    let query = this.adminClient
      .schema('core')
      .from('users')
      .select('user_id, name, email, role_id, is_active, created_at');
    if (callerRoleId === 5 || callerRoleId === 2)
      query = query.neq('role_id', 1);
    if (search)
      query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%`);

    const { data, error } = await query.order('created_at', {
      ascending: false,
    });
    if (error)
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true, data: data || [] };
  }

  // Staff-only — Business Owner and Manager. "Deactivate" rather than
  // delete (business decision): this project uses no foreign-key
  // constraints, so deleting a user would leave their bookings, pets, and
  // activity records pointing at a user_id that no longer exists.
  // is_active is enforced on login() and on every RolesGuard-protected
  // request (libs/common/src/rbac/rbac.guard.ts) — without that, this
  // flag would do nothing.
  async setAccountActive(
    callerRoleId: number,
    targetUserId: string,
    active: boolean,
  ) {
    const { data: target, error: fetchError } = await this.adminClient
      .schema('core')
      .from('users')
      .select('role_id')
      .eq('user_id', targetUserId)
      .maybeSingle();
    if (fetchError)
      throw new HttpException(
        fetchError.message,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    if (!target)
      throw new HttpException('Account not found.', HttpStatus.NOT_FOUND);
    if (callerRoleId === 5 && target.role_id === 1) {
      throw new HttpException(
        'Managers cannot deactivate Business Owner accounts.',
        HttpStatus.FORBIDDEN,
      );
    }

    // GAP FIX (write-through): previously returned no record at all after
    // the update — the frontend had no way to reflect the status change in
    // its own local list without a full GET /auth/accounts refetch. Same
    // field selection as listAccounts/createAccount above.
    const { data: updated, error } = await this.adminClient
      .schema('core')
      .from('users')
      .update({ is_active: active, updated_at: new Date().toISOString() })
      .eq('user_id', targetUserId)
      .select('user_id, name, email, role_id, is_active, created_at')
      .single();
    if (error)
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return {
      success: true,
      message: active ? 'Account reactivated.' : 'Account deactivated.',
      data: updated,
    };
  }

  // GAP FIX: signInWithPassword() was previously called on this.adminClient
  // — the shared, singleton instance every method on this service reuses.
  // Signing in on a client overwrites its internal session, so every
  // subsequent query on that SAME instance ran under the just-logged-in
  // user's RLS context instead of service-role, not just within this
  // method but for any later call anywhere else in the service too. This
  // was reproducible for role_id=2 (Front Desk) specifically because no
  // RLS policy happens to let that role self-select its own row — role 1
  // only "worked" by RLS coincidence, not by design. Verified directly:
  // a completely fresh client for the credential check leaves
  // this.adminClient's service-role session untouched.
  async login(body: any) {
    const authClient = SupabaseFactory.createAdminClient();
    const { data: authData, error: authError } =
      await authClient.auth.signInWithPassword({
        email: body.email,
        password: body.password,
      });

    if (authError || !authData.session) {
      throw new HttpException(
        authError?.message || 'Unauthorized',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // GAP FIX: a login immediately following that same account's own signup
    // can race signup's core.users insert — admin.createUser() + the insert
    // in createAccount() can take up to ~24s under supabase.factory.ts's
    // retry/timeout logic, and this select ran in that window finds zero
    // rows. Confirmed live: a freshly created account's core.users row only
    // existed at the exact instant the very next login request for it
    // arrived, producing this exact zero-row case. .maybeSingle() + one
    // short bounded retry turns that race into a brief wait instead of an
    // opaque 500 — same 2-attempt shape verifySupabaseUser already uses
    // above for the same kind of transient condition.
    // Recursive instead of a for-loop (SonarQube typescript:S9382 "await in
    // loop" — the two attempts are intentionally sequential, not a batch
    // that could run concurrently, so recursion is the correct shape here,
    // not a suppressed warning): same 2-attempt max, same bail-on-first-hit,
    // same 500ms delay between attempts.
    const userData = await this.fetchUserProfileForLogin(authData.user.id);

    if (!userData)
      throw new HttpException(
        'Could not fetch user profile',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    // GAP FIX: is_active did nothing before this — accounts.service's
    // "deactivate" only set the column, nothing ever read it. Checked
    // here (zero regression risk: every existing account already has
    // is_active defaulting to true) and in RolesGuard for every
    // subsequent request from an already-issued token.
    if (userData.is_active === false) {
      throw new HttpException(
        'This account has been deactivated.',
        HttpStatus.FORBIDDEN,
      );
    }

    return {
      success: true,
      data: {
        access_token: authData.session.access_token,
        // GAP FIX: login() never returned a refresh_token even though
        // Supabase's own signInWithPassword() already generates one on
        // every login (authData.session.refresh_token, right above) --
        // sessions expired after exactly 1 hour with no recovery path,
        // and the frontend genuinely had nothing to refresh with. See
        // refresh() below, which spends this same value.
        refresh_token: authData.session.refresh_token,
        user: {
          user_id: userData.user_id,
          name: userData.name,
          email: userData.email,
          role_id: userData.role_id,
          specialization: userData.specialization,
          created_at: userData.created_at,
          phone: userData.contact_number,
        },
      },
    };
  }

  // Companion to login()'s now-returned refresh_token. Fresh client, not
  // this.adminClient -- same reasoning as login()'s own comment above:
  // refreshing a session on the shared singleton would overwrite its
  // internal service-role session for every other call on this instance.
  async refresh(body: { refresh_token: string }) {
    const authClient = SupabaseFactory.createAdminClient();
    const { data, error } = await authClient.auth.refreshSession({
      refresh_token: body.refresh_token,
    });
    if (error || !data.session) {
      throw new HttpException(
        error?.message || 'Invalid or expired refresh token.',
        HttpStatus.UNAUTHORIZED,
      );
    }
    return {
      success: true,
      data: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    };
  }

  // GAP FIX: "Forgot Password?" on the frontend was entirely fake -- local
  // validation only, no backend call at all. Supabase's own hosted reset
  // email was tested live against this project's real instance
  // (POST /auth/v1/recover, 200 response) and confirmed NOT delivering --
  // a real inbox checked twice received nothing, consistent with signup
  // already bypassing Supabase's own confirmation email entirely
  // (email_confirm: true above). Custom token pair instead, emailed via
  // Resend -- the same already-working email path used for booking
  // confirmations. Always returns the same generic message whether or not
  // the email matched an account -- never reveals which emails exist.
  async forgotPassword(email: string) {
    const GENERIC_RESPONSE = {
      success: true,
      message:
        'If an account exists for this email, a password reset link has been sent.',
    };

    const { data: userData } = await this.adminClient
      .schema('core')
      .from('users')
      .select('user_id, name')
      .eq('email', email)
      .maybeSingle();
    if (!userData) return GENERIC_RESPONSE;

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto
      .createHash('sha256')
      .update(rawToken)
      .digest('hex');
    const expiresAt = new Date(
      Date.now() + PASSWORD_RESET_TOKEN_TTL_MS,
    ).toISOString();

    const { error } = await this.adminClient
      .schema('core')
      .from('password_reset_tokens')
      .insert({
        user_id: userData.user_id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      });
    if (error)
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);

    const resetLink = `${resolveFrontendBaseUrl()}/reset-password?token=${rawToken}`;

    // Best-effort, same posture as the booking-confirmation email: a
    // dispatch failure shouldn't turn into a 500 that also reveals whether
    // the account exists via a different error shape.
    try {
      // GAP FIX: same CI-quota-exhaustion reasoning as sendOneMarketingEmail
      // below -- skips the real network call only when CI's own
      // DISABLE_EMAIL_SENDING flag is set, never in local/dev.
      if (process.env.DISABLE_EMAIL_SENDING === 'true') {
        console.log(
          `📧 Email sending disabled (test environment) — skipped password reset email to ${email}.`,
        );
      } else {
        const { Resend } = require('resend');
        const apiKey = process.env.RESEND_API_KEY;
        if (!apiKey || apiKey.startsWith('re_your_actual')) {
          console.warn(
            '⚠️ Resend API Key is missing or unconfigured — password reset email not sent.',
          );
        } else {
          const resend = new Resend(apiKey);
          const sendResult = await resend.emails.send({
            from: 'Pawsitive Pet Hotel <noreply@mail.pawsitivemakaticity.com>',
            to: email,
            subject: 'Reset your Pawsitive password',
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e0e0e0; padding: 20px; border-radius: 10px;">
                <h2 style="color: #2c3e50; border-bottom: 2px solid #f1c40f; padding-bottom: 10px;">Reset your password</h2>
                <p>Hi ${userData.name || 'there'},</p>
                <p>We received a request to reset your Pawsitive account password.</p>
                <p style="margin: 20px 0;">
                  <a href="${resetLink}" style="background-color: #0b3c3f; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold;">Reset Password</a>
                </p>
                <p><strong>This link expires in 1 hour.</strong></p>
                <p>If you didn't request this, you can safely ignore this email — your password will stay unchanged.</p>
                <hr style="border: none; border-top: 1px solid #e0e0e0; margin-top: 20px;" />
                <p style="font-size: 12px; color: #7f8c8d; text-align: center;">Pawsitive Pet Hotel, Inc. • Automated System Notification</p>
              </div>
            `,
          });
          // GAP FIX: this used to log "✅ dispatched" unconditionally,
          // regardless of what Resend's response actually said -- Resend
          // returns a real error as DATA (e.g. the sandbox-domain rejection:
          // "You can only send testing emails to your own email address"),
          // it doesn't throw, so that error was silently swallowed and every
          // failed send still looked like a success in the logs. Confirmed
          // live this was hiding a real, ongoing delivery failure.
          if (sendResult?.error) {
            console.error(
              `⚠️ Password reset email to ${email} was rejected by Resend:`,
              sendResult.error.message,
            );
          } else {
            console.log(
              `✅ Password reset email dispatched to ${email} (id: ${sendResult?.data?.id})`,
            );
          }
        }
      }
    } catch (emailError) {
      const errorMessage =
        emailError instanceof Error ? emailError.message : String(emailError);
      console.error('⚠️ Password reset email dispatch failed:', errorMessage);
    }

    return GENERIC_RESPONSE;
  }

  // Companion to forgotPassword above. Admin API password update (not
  // signInWithPassword/a user session) since the caller has no session at
  // all at this point -- they got here from an emailed link, not a login.
  async resetPassword(token: string, newPassword: string) {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const { data: tokenRow, error: fetchError } = await this.adminClient
      .schema('core')
      .from('password_reset_tokens')
      .select('token_id, user_id, expires_at, used_at')
      .eq('token_hash', tokenHash)
      .maybeSingle();
    if (fetchError)
      throw new HttpException(
        fetchError.message,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );

    if (
      !tokenRow ||
      tokenRow.used_at ||
      new Date(tokenRow.expires_at).getTime() < Date.now()
    ) {
      throw new HttpException(
        'This reset link is invalid or has expired.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const { error: updateError } =
      await this.adminClient.auth.admin.updateUserById(tokenRow.user_id, {
        password: newPassword,
      });
    if (updateError)
      throw new HttpException(
        updateError.message,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );

    // Single-use: marked used only after the password update actually
    // succeeds, so a failed update leaves the token redeemable to retry.
    await this.adminClient
      .schema('core')
      .from('password_reset_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('token_id', tokenRow.token_id);

    return {
      success: true,
      message:
        'Password reset successfully. You can now log in with your new password.',
    };
  }

  // Extracted out of login() solely to replace a for-loop containing an
  // await (SonarQube typescript:S9382) with recursion — behavior is
  // byte-for-byte identical: up to 2 attempts, returns as soon as a row is
  // found, a single 500ms wait between attempt 1 and attempt 2, null if
  // neither attempt finds the row.
  private async fetchUserProfileForLogin(
    userId: string,
    attempt = 0,
  ): Promise<{
    user_id: string;
    name: string;
    email: string;
    role_id: number;
    is_active: boolean;
    specialization: string | null;
    created_at: string;
    contact_number: string | null;
  } | null> {
    const { data, error: dbError } = await this.adminClient
      .schema('core')
      .from('users')
      .select('user_id, name, email, role_id, is_active, specialization, created_at, contact_number')
      .eq('user_id', userId)
      .maybeSingle();

    if (dbError)
      throw new HttpException(
        'Could not fetch user profile',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );

    if (data) return data;

    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return this.fetchUserProfileForLogin(userId, attempt + 1);
    }

    return null;
  }

  async googleSync(body: any) {
    const accessToken = body.access_token;
    if (!accessToken) {
      throw new HttpException(
        'access_token is required',
        HttpStatus.BAD_REQUEST,
      );
    }

    const googleUser = await verifySupabaseUser(this.adminClient, accessToken);

    const { data: existingUser, error: fetchError } = await this.adminClient
      .schema('core')
      .from('users')
      .select('user_id, name, email, role_id, created_at, contact_number')
      .eq('user_id', googleUser.id)
      .maybeSingle();

    if (fetchError) {
      throw new HttpException(
        'Could not fetch user profile',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    let profile = existingUser;

    if (!profile) {
      const name =
        googleUser.user_metadata?.full_name ||
        googleUser.user_metadata?.name ||
        googleUser.email;

      const { data: insertedUser, error: insertError } = await this.adminClient
        .schema('core')
        .from('users')
        .insert({
          user_id: googleUser.id,
          email: googleUser.email,
          name,
          role_id: 4,
        })
        .select('user_id, name, email, role_id, created_at, contact_number')
        .single();

      if (insertError) {
        throw new HttpException(
          insertError.message,
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }

      profile = insertedUser;
    }

    return {
      success: true,
      data: {
        access_token: accessToken,
        user: {
          user_id: profile.user_id,
          name: profile.name,
          email: profile.email,
          role_id: profile.role_id,
          created_at: profile.created_at,
          phone: profile.contact_number,
        },
      },
    };
  }

  async changePassword(userId: string, body: any) {
    const { current_password, new_password } = body;

    if (!current_password || !new_password) {
      throw new HttpException(
        'current_password and new_password are required',
        HttpStatus.BAD_REQUEST,
      );
    }

    const { data: userData, error: userError } = await this.adminClient
      .schema('core')
      .from('users')
      .select('email')
      .eq('user_id', userId)
      .single();

    if (userError || !userData) {
      throw new HttpException(
        'Could not fetch user profile',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // GAP FIX: same shared-client session hazard as login() above — use a
    // throwaway client for the credential check so this.adminClient's
    // service-role session is never touched, including for the
    // updateUserById admin call right after this.
    const { error: verifyError } =
      await SupabaseFactory.createAdminClient().auth.signInWithPassword({
        email: userData.email,
        password: current_password,
      });

    if (verifyError) {
      throw new HttpException(
        'Current password is incorrect',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const { error: updateError } =
      await this.adminClient.auth.admin.updateUserById(userId, {
        password: new_password,
      });

    if (updateError) {
      throw new HttpException(
        updateError.message,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return {
      success: true,
      message: 'Password updated successfully.',
    };
  }

  // GAP FIX: the Pet Owner Settings page's "Marketing emails" toggle only
  // ever flipped local React state -- no backend call existed at all, so
  // it silently did nothing and reset on every reload, despite
  // LegalPage.jsx's own copy explicitly promising users can manage this
  // from Settings. Real persistence now exists; there is no marketing-send
  // feature in this codebase yet to gate on it (confirmed: only
  // transactional emails exist, e.g. booking confirmation), so
  // canSendMarketingEmail below is a ready-to-call guard with nothing
  // calling it yet, not a currently-exercised code path.
  async getMarketingPreference(userId: string) {
    const { data, error } = await this.adminClient
      .schema('core')
      .from('users')
      .select('marketing_opt_in')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    if (!data) throw new HttpException('User not found', HttpStatus.NOT_FOUND);

    return { success: true, marketing_opt_in: data.marketing_opt_in };
  }

  async updateMarketingPreference(userId: string, optIn: boolean) {
    const { data, error } = await this.adminClient
      .schema('core')
      .from('users')
      .update({ marketing_opt_in: optIn, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .select('marketing_opt_in')
      .maybeSingle();
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    if (!data) throw new HttpException('User not found', HttpStatus.NOT_FOUND);

    return { success: true, marketing_opt_in: data.marketing_opt_in, message: 'Preference saved.' };
  }

  // Real send-gate, ready for whenever a real marketing-send feature exists
  // -- every future marketing dispatch should check this before sending,
  // the same way a password-reset email never should. Not called from
  // anywhere in this codebase yet, since there is nothing to gate.
  async canSendMarketingEmail(userId: string): Promise<boolean> {
    const { data } = await this.adminClient
      .schema('core')
      .from('users')
      .select('marketing_opt_in')
      .eq('user_id', userId)
      .maybeSingle();
    return data?.marketing_opt_in !== false;
  }

  // GAP FIX: canSendMarketingEmail above was a ready-to-call guard with
  // nothing calling it -- this is the real send path. Fire-and-forget by
  // design (confirmed with the user): 275 real Pet Owners today, sequential
  // Resend calls (this codebase's only email pattern -- no batching/queue
  // exists anywhere) could take 1-2+ minutes synchronously. The caller gets
  // an immediate recipient count instead of a request that blocks that long
  // or risks a gateway timeout, same "a failure here shouldn't fail the
  // triggering action" posture as this.notify()'s own fire-and-forget calls.
  // test_email (confirmed with the user) bypasses the real fan-out entirely
  // and sends one preview synchronously instead -- both a real "preview
  // before blasting everyone" feature and the only safe way to verify this
  // send path without emailing all 275 real opted-in customers.
  // .or(...) below matches canSendMarketingEmail's own `!== false` check --
  // a plain .neq('marketing_opt_in', false) would silently exclude every
  // NULL row (SQL's `NULL <> false` is NULL, not true), which is wrong here
  // since NULL means "never explicitly opted out," not "excluded."
  async sendMarketingEmail(subject: string, html: string, testEmail?: string) {
    if (testEmail) {
      const result = await this.sendOneMarketingEmail(testEmail, subject, html);
      return {
        success: result.ok,
        message: result.ok
          ? `Preview sent to ${testEmail}.`
          : `Preview to ${testEmail} failed: ${result.errorMessage}`,
        recipient_count: result.ok ? 1 : 0,
      };
    }

    const { data: recipients, error } = await this.adminClient
      .schema('core')
      .from('users')
      .select('user_id, email, name')
      .eq('role_id', 4)
      .eq('is_active', true)
      .or('marketing_opt_in.is.null,marketing_opt_in.eq.true');
    if (error)
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);

    const list = recipients || [];
    // Not awaited -- intentionally fire-and-forget, see comment above.
    void this.dispatchMarketingEmails(list, subject, html);

    return {
      success: true,
      message: `Queued for ${list.length} recipient${list.length === 1 ? '' : 's'}.`,
      recipient_count: list.length,
    };
  }

  private async sendOneMarketingEmail(
    toEmail: string,
    subject: string,
    html: string,
  ): Promise<{ ok: boolean; errorMessage?: string }> {
    // GAP FIX: CI's integration-test job runs the full booking/payment-proof
    // suite against this same Resend account on every push, on top of
    // whatever local runs also share it -- confirmed live (2026-12-09) this
    // exhausts Resend's real daily sending quota, failing this test with no
    // code defect involved. CI sets DISABLE_EMAIL_SENDING=true (see
    // deploy.yml) to skip the real network call and report success, same as
    // production would once Resend actually accepts the send -- local/dev
    // .env never sets this, so manual/live testing keeps hitting the real
    // Resend API exactly as before.
    if (process.env.DISABLE_EMAIL_SENDING === 'true') {
      console.log(
        `📧 Email sending disabled (test environment) — skipped marketing email to ${toEmail}.`,
      );
      return { ok: true };
    }
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey || apiKey.startsWith('re_your_actual')) {
      console.warn(
        '⚠️ Resend API Key is missing or unconfigured — marketing email not sent.',
      );
      return { ok: false, errorMessage: 'Resend API key is not configured.' };
    }
    try {
      const { Resend } = require('resend');
      const resend = new Resend(apiKey);
      const sendResult = await resend.emails.send({
        from: 'Pawsitive Pet Hotel <noreply@mail.pawsitivemakaticity.com>',
        to: toEmail,
        subject,
        html,
      });
      if (sendResult?.error) {
        console.error(
          `⚠️ Marketing email to ${toEmail} was rejected by Resend:`,
          sendResult.error.message,
        );
        return { ok: false, errorMessage: sendResult.error.message };
      }
      console.log(
        `✅ Marketing email dispatched to ${toEmail} (id: ${sendResult?.data?.id})`,
      );
      return { ok: true };
    } catch (emailError) {
      const errorMessage =
        emailError instanceof Error ? emailError.message : String(emailError);
      console.error(`⚠️ Marketing email to ${toEmail} failed:`, errorMessage);
      return { ok: false, errorMessage };
    }
  }

  private async dispatchMarketingEmails(
    recipients: { user_id: string; email: string; name: string }[],
    subject: string,
    html: string,
  ): Promise<void> {
    for (const recipient of recipients) {
      // Re-checked at send time, not just at the query above -- an opt-out
      // between the initial query and this send (which, across hundreds of
      // recipients sent sequentially, can be real wall-clock minutes later)
      // is still honored.
      // eslint-disable-next-line no-await-in-loop
      if (!(await this.canSendMarketingEmail(recipient.user_id))) continue;
      // eslint-disable-next-line no-await-in-loop
      await this.sendOneMarketingEmail(recipient.email, subject, html);
    }
  }

  // GAP FIX: Settings' display name/phone edits only ever flipped local
  // React state -- no backend call existed, so a changed name/phone was
  // lost on next login. phone maps to the real contact_number column
  // (public field name kept as "phone" to match what every Settings view
  // already sends via onUpdateProfile({name, phone})).
  async updateProfile(
    userId: string,
    fields: { name?: string; phone?: string },
  ) {
    const updateRow: Record<string, string> = {};
    if (fields.name !== undefined) updateRow.name = fields.name;
    if (fields.phone !== undefined) updateRow.contact_number = fields.phone;

    if (Object.keys(updateRow).length === 0) {
      throw new HttpException(
        'No fields provided to update.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const { data, error } = await this.adminClient
      .schema('core')
      .from('users')
      .update({ ...updateRow, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .select('user_id, name, contact_number')
      .maybeSingle();
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    if (!data) throw new HttpException('User not found', HttpStatus.NOT_FOUND);

    return {
      success: true,
      message: 'Profile updated successfully.',
      data: { user_id: data.user_id, name: data.name, phone: data.contact_number },
    };
  }
}
