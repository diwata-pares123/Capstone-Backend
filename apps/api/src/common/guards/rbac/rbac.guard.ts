import { Injectable, CanActivate, ExecutionContext, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';

@Injectable()
export class RolesGuard implements CanActivate {
  private supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  constructor(private allowedRoles: number[]) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader) throw new UnauthorizedException('Missing token');
    const token = authHeader.split(' ')[1];

    const { data: { user }, error } = await this.supabase.auth.getUser(token);
    if (error || !user) throw new UnauthorizedException('Invalid token');

    const { data: userData } = await this.supabase
      .schema('core')
      .from('users')
      .select('role_id')
      .eq('user_id', user.id)
      .single();

    if (!userData || !this.allowedRoles.includes(userData.role_id)) {
      throw new ForbiddenException('You do not have permission to access this resource.');
    }

    request.user = { id: user.id, role_id: userData.role_id };
    return true;
  }
}