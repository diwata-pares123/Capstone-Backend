// apps/api/src/auth/auth.service.ts
import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

@Injectable()
export class AuthService {
  private supabase: SupabaseClient;

  constructor() {
    this.supabase = createClient(
      process.env.SUPABASE_URL || '', 
      process.env.SUPABASE_SERVICE_ROLE_KEY || ''
    );
  }

  async signUp(body: any) {
    // 1. Create user in Supabase Auth
    const { data: authData, error: authError } = await this.supabase.auth.signUp({
      email: body.email,
      password: body.password,
    });
    if (authError || !authData.user) {
      throw new HttpException(authError?.message || 'Auth registration failed', HttpStatus.BAD_REQUEST);
    }

    // 2. Insert profile record into core.users table matching your SQL schema
    const { error: dbError } = await this.supabase
      .schema('core')
      .from('users')
      .insert({
        user_id: authData.user.id, // Maps to UUID primary key
        email: body.email,
        name: body.name,
        role_id: body.role_id,     // 1, 2, 3, or 4
        contact_number: body.contact_number,
        address: body.address,
      });

    if (dbError) throw new HttpException(dbError.message, HttpStatus.INTERNAL_SERVER_ERROR);

    // ✅ Matches successful Response (201 Created) from the API Contract
    return { 
      success: true, 
      message: 'Account created successfully.',
      data: {
        user_id: authData.user.id,
        role_id: body.role_id
      }
    };
  }

  async login(body: any) {
    // 1. Authenticate with Supabase
    const { data: authData, error: authError } = await this.supabase.auth.signInWithPassword({
      email: body.email,
      password: body.password,
    });
    if (authError || !authData.session) {
      throw new HttpException(authError?.message || 'Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    // 2. Fetch specific user data from core.users to get profile state
    const { data: userData, error: dbError } = await this.supabase
      .schema('core')
      .from('users')
      .select('user_id, name, email, role_id')
      .eq('user_id', authData.user.id)
      .single();

    if (dbError) throw new HttpException('Could not fetch user profile', HttpStatus.INTERNAL_SERVER_ERROR);

    // ✅ Matches successful Response (200 OK) from the API Contract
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