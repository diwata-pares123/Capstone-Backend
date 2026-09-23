import { Injectable, NestInterceptor, ExecutionContext, CallHandler, ConflictException } from '@nestjs/common';
import { Observable, of } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';
import { SupabaseFactory } from '@app/common';

// GAP FIX: no idempotency protection existed before this. A caller can now
// send an `Idempotency-Key` header on a mutating request; if the same key is
// replayed (e.g. an AI agent retrying after a timeout, or a slow double
// click), the stored result is returned instead of re-running the handler.
//
// Purely additive: no key, no logged-in user, or a read-only method (GET) —
// this is a complete no-op, request flows exactly as it did before this
// feature existed. Nothing currently calling the API sends this header, so
// this is invisible until a caller deliberately opts in.
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();

    const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
    const userId = request.user?.user_id;
    const isMutating = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method);

    if (!idempotencyKey || !userId || !isMutating) {
      return next.handle();
    }

    const adminClient = SupabaseFactory.createAdminClient();
    const endpoint = `${request.method} ${request.originalUrl || request.url}`;

    const { data: existing } = await adminClient
      .schema('system')
      .from('idempotency_keys')
      .select('*')
      .eq('idempotency_key', idempotencyKey)
      .eq('user_id', userId)
      .maybeSingle();

    if (existing) {
      if (existing.status === 'completed') {
        response.status(existing.response_status_code || 200);
        return of(existing.response_body);
      }
      throw new ConflictException('A request with this idempotency key is already being processed.');
    }

    await adminClient.schema('system').from('idempotency_keys').insert({
      idempotency_key: idempotencyKey,
      user_id: userId,
      endpoint,
      status: 'in_progress',
    });

    return next.handle().pipe(
      tap((result) => {
        adminClient
          .schema('system')
          .from('idempotency_keys')
          .update({
            status: 'completed',
            response_status_code: response.statusCode || 200,
            response_body: result,
            completed_at: new Date().toISOString(),
          })
          .eq('idempotency_key', idempotencyKey)
          .eq('user_id', userId)
          .then(() => {}, () => {});
      }),
      catchError((err) => {
        adminClient
          .schema('system')
          .from('idempotency_keys')
          .delete()
          .eq('idempotency_key', idempotencyKey)
          .eq('user_id', userId)
          .then(() => {}, () => {});
        throw err;
      }),
    );
  }
}
