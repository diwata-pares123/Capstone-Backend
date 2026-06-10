import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

@Injectable()
export class AuthService {
  private supabase: SupabaseClient;

  constructor() {
    this.supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  }

  async signUp(body: any) {
    const { data: authData, error: authError } = await this.supabase.auth.signUp({
      email: body.email,
      password: body.password,
    });
    if (authError) throw new HttpException(authError.message, HttpStatus.BAD_REQUEST);

    const { error: dbError } = await this.supabase
      .schema('core')
      .from('users')
      .insert({
        user_id: authData.user.id,
        email: body.email,
        name: body.name,
        contact_number: body.contact_number,
        address: body.address,
        role_id: body.role_id,
      });

    if (dbError) throw new HttpException(dbError.message, HttpStatus.INTERNAL_SERVER_ERROR);

    return { success: true, message: 'Account created successfully.' };
  }

  async login(body: any) {
    const { data: authData, error: authError } = await this.supabase.auth.signInWithPassword({
      email: body.email,
      password: body.password,
    });
    if (authError) throw new HttpException(authError.message, HttpStatus.UNAUTHORIZED);

    const { data: userData, error: dbError } = await this.supabase
      .schema('core')
      .from('users')
      .select('name, email, role_id')
      .eq('user_id', authData.user.id)
      .single();

    if (dbError) throw new HttpException('Could not fetch user profile', HttpStatus.INTERNAL_SERVER_ERROR);

    return {
      success: true,
      data: { access_token: authData.session.access_token, user: userData }
    };
  }
}