import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';
import { SupabaseFactory } from '@app/common';

// GAP FIX: no audit trail existed before this. Logs every mutating request
// (who, what endpoint, whether it succeeded) to system.action_log.
//
// `source` defaults to 'traditional-ui' since nothing else calls this API
// today — the future AI agent just needs to send `X-Request-Source:
// ai-agent` to get correctly attributed, no backend change needed then.
//
// Logging is fire-and-forget and swallows its own errors: a broken audit
// write must never break the real request it's trying to log.
@Injectable()
export class ActionLogInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();

    const isMutating = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(
      request.method,
    );
    if (!isMutating) {
      return next.handle();
    }

    const userId = request.user?.user_id || null;
    const endpoint = request.originalUrl || request.url;
    const method = request.method;
    const source = request.headers['x-request-source'] || 'traditional-ui';

    const writeLog = (statusCode: number, success: boolean) => {
      SupabaseFactory.createAdminClient()
        .schema('system')
        .from('action_log')
        .insert({
          user_id: userId,
          endpoint,
          method,
          source,
          status_code: statusCode,
          success,
        })
        .then(
          () => {},
          () => {},
        );
    };

    return next.handle().pipe(
      tap(() => {
        writeLog(response.statusCode || 200, true);
      }),
      catchError((err) => {
        const statusCode = err?.getStatus?.() || err?.status || 500;
        writeLog(statusCode, false);
        throw err;
      }),
    );
  }
}
