// apps/api/src/common/guards/rbac/rbac.guard.ts
import { Injectable, CanActivate, ExecutionContext, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SupabaseFactory, verifySupabaseUser } from '../supabase.factory';
// FIX 3: Added the extra '/roles' to match your folder structure
import { ROLES_KEY } from '../roles/roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<number[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest();
    const token = request.headers.authorization?.split(' ')[1];
    if (!token) throw new UnauthorizedException('No token provided');

    const adminClient = SupabaseFactory.createAdminClient();
    const user = await verifySupabaseUser(adminClient, token);

    const { data: userData, error: dbError } = await adminClient
      .schema('core')
      .from('users')
      .select('role_id, is_active')
      .eq('user_id', user.id)
      .single();

    if (dbError || !userData) throw new UnauthorizedException('User profile not found');
    // GAP FIX: deactivating an account (auth.service.ts setAccountActive)
    // did nothing without this — a deactivated user's existing token kept
    // working on every protected route. Zero regression risk: every
    // existing account already has is_active defaulting to true.
    if (userData.is_active === false) throw new UnauthorizedException('This account has been deactivated.');

    request.user = {
      user_id: user.id, 
      role_id: userData.role_id,
      access_token: token 
    };

    if (!requiredRoles) return true;

    if (!requiredRoles.includes(userData.role_id)) {
      throw new ForbiddenException('Access denied: Insufficient permissions');
    }

    return true;
  }
}