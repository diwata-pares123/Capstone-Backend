// apps/api/src/common/guards/rbac.guard.ts
import { 
  Injectable, 
  CanActivate, 
  ExecutionContext, 
  UnauthorizedException, 
  ForbiddenException 
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

@Injectable()
export class RolesGuard implements CanActivate {
  private supabase: SupabaseClient;

  constructor(private reflector: Reflector) {
    this.supabase = createClient(
      process.env.SUPABASE_URL || '', 
      process.env.SUPABASE_SERVICE_ROLE_KEY || ''
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 1. Get roles defined on the controller handler route
    const requiredRoles = this.reflector.get<number[]>('roles', context.getHandler());
    if (!requiredRoles) {
      return true; // If no roles are specified, allow public gateway traffic
    }

    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader) throw new UnauthorizedException('Missing token');
    const token = authHeader.split(' ')[1];

    // 2. Cross-verify JWT authenticity against Supabase instance
    const { data: { user }, error } = await this.supabase.auth.getUser(token);
    if (error || !user) throw new UnauthorizedException('Invalid token');

    // 3. Verify real-time user assignment role via core.users database state
    const { data: userData } = await this.supabase
      .schema('core')
      .from('users')
      .select('role_id')
      .eq('user_id', user.id)
      .single();

    if (!userData || !requiredRoles.includes(userData.role_id)) {
      throw new ForbiddenException('You do not have permission to access this resource.');
    }

    // 4. Bind session payload directly to request context object for target microservice proxies
    request.user = { id: user.id, role_id: userData.role_id };
    return true;
  }
}