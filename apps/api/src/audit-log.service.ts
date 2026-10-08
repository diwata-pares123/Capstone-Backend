import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseFactory, parsePagination, buildPaginatedResponse } from '@app/common';

// Replaces Capstone-Frontend's utils/auditLog.js (localStorage only).
// Reads system.action_log, written by ActionLogInterceptor — lives here,
// directly against Supabase like AuthService, rather than going through a
// microservice: this is gateway-owned data (the interceptor that writes
// it runs in this same process), there's no other service with a
// legitimate claim to it.
@Injectable()
export class AuditLogService {
  private readonly adminClient = SupabaseFactory.createAdminClient();

  async listAuditLog(page?: string | number, pageSize?: string | number) {
    const { page: p, pageSize: ps, from, to } = parsePagination(page, pageSize);

    const { data, error, count } = await this.adminClient
      .schema('system')
      .from('action_log')
      .select('log_id, user_id, endpoint, method, status_code, success, source, created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('log_id', { ascending: true }) // unique tiebreaker: same-timestamp entries tie across pages
      .range(from, to);

    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);

    const rows = data || [];
    const userIds = [...new Set(rows.map((r: any) => r.user_id).filter(Boolean))];
    let userMap = new Map<string, string>();
    if (userIds.length > 0) {
      const { data: users, error: usersError } = await this.adminClient.schema('core').from('users').select('user_id, name').in('user_id', userIds);
      if (usersError) throw new HttpException(usersError.message, HttpStatus.INTERNAL_SERVER_ERROR);
      userMap = new Map((users || []).map((u: any) => [u.user_id, u.name]));
    }

    const formatted = rows.map((r: any) => ({
      id: r.log_id,
      actor: r.user_id ? userMap.get(r.user_id) || 'Unknown User' : 'Guest',
      endpoint: r.endpoint,
      method: r.method,
      status_code: r.status_code,
      success: r.success,
      source: r.source,
      timestamp: r.created_at,
    }));

    return { success: true, ...buildPaginatedResponse(formatted, p, ps, count || 0) };
  }
}
