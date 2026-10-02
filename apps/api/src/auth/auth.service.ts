// apps/api/src/auth/auth.service.ts
import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseFactory, verifySupabaseUser } from '@app/common'; // <-- FIXED IMPORT!
@Injectable()
export class AuthService {
private readonly adminClient = SupabaseFactory.createAdminClient();

  async signUp(body: any) {
    const { data: authData, error: authError } = await this.adminClient.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: true,
    });

    if (authError || !authData.user) {
      throw new HttpException(authError?.message || 'Registration failed', HttpStatus.BAD_REQUEST);
    }

    const { error: dbError } = await this.adminClient.schema('core').from('users').insert({
      user_id: authData.user.id,
      email: body.email,
      name: body.name,
      role_id: body.role_id,
      contact_number: body.contact_number,
      address: body.address,
      specialization: body.specialization,
    });

    if (dbError) throw new HttpException(dbError.message, HttpStatus.INTERNAL_SERVER_ERROR);

    return { 
      success: true, 
      message: 'Account created successfully.',
      data: { user_id: authData.user.id, role_id: body.role_id }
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
    const { data: authData, error: authError } = await authClient.auth.signInWithPassword({
      email: body.email,
      password: body.password,
    });

    if (authError || !authData.session) {
      throw new HttpException(authError?.message || 'Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    const { data: userData, error: dbError } = await this.adminClient
      .schema('core')
      .from('users')
      .select('user_id, name, email, role_id')
      .eq('user_id', authData.user.id)
      .single();

    if (dbError) throw new HttpException('Could not fetch user profile', HttpStatus.INTERNAL_SERVER_ERROR);

    return {
      success: true,
      data: {
        access_token: authData.session.access_token,
        user: {
          user_id: userData.user_id,
          name: userData.name,
          email: userData.email,
          role_id: userData.role_id
        }
      }
    };
  }

  async googleSync(body: any) {
    const accessToken = body.access_token;
    if (!accessToken) {
      throw new HttpException('access_token is required', HttpStatus.BAD_REQUEST);
    }

    const googleUser = await verifySupabaseUser(this.adminClient, accessToken);

    const { data: existingUser, error: fetchError } = await this.adminClient
      .schema('core')
      .from('users')
      .select('user_id, name, email, role_id')
      .eq('user_id', googleUser.id)
      .maybeSingle();

    if (fetchError) {
      throw new HttpException('Could not fetch user profile', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    let profile = existingUser;

    if (!profile) {
      const name = googleUser.user_metadata?.full_name || googleUser.user_metadata?.name || googleUser.email;

      const { data: insertedUser, error: insertError } = await this.adminClient
        .schema('core')
        .from('users')
        .insert({
          user_id: googleUser.id,
          email: googleUser.email,
          name,
          role_id: 4,
        })
        .select('user_id, name, email, role_id')
        .single();

      if (insertError) {
        throw new HttpException(insertError.message, HttpStatus.INTERNAL_SERVER_ERROR);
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
          role_id: profile.role_id
        }
      }
    };
  }

  async changePassword(userId: string, body: any) {
    const { current_password, new_password } = body;

    if (!current_password || !new_password) {
      throw new HttpException('current_password and new_password are required', HttpStatus.BAD_REQUEST);
    }

    const { data: userData, error: userError } = await this.adminClient
      .schema('core')
      .from('users')
      .select('email')
      .eq('user_id', userId)
      .single();

    if (userError || !userData) {
      throw new HttpException('Could not fetch user profile', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    // GAP FIX: same shared-client session hazard as login() above — use a
    // throwaway client for the credential check so this.adminClient's
    // service-role session is never touched, including for the
    // updateUserById admin call right after this.
    const { error: verifyError } = await SupabaseFactory.createAdminClient().auth.signInWithPassword({
      email: userData.email,
      password: current_password,
    });

    if (verifyError) {
      throw new HttpException('Current password is incorrect', HttpStatus.UNAUTHORIZED);
    }

    const { error: updateError } = await this.adminClient.auth.admin.updateUserById(userId, {
      password: new_password,
    });

    if (updateError) {
      throw new HttpException(updateError.message, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return {
      success: true,
      message: 'Password updated successfully.',
    };
  }
}