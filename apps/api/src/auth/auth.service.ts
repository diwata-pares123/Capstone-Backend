// apps/api/src/auth/auth.service.ts
import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseFactory } from '@app/common'; // <-- FIXED IMPORT!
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
    });

    if (dbError) throw new HttpException(dbError.message, HttpStatus.INTERNAL_SERVER_ERROR);

    return { 
      success: true, 
      message: 'Account created successfully.',
      data: { user_id: authData.user.id, role_id: body.role_id }
    };
  }

  async login(body: any) {
    const { data: authData, error: authError } = await this.adminClient.auth.signInWithPassword({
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
}