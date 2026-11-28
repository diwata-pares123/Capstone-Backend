import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

// GAP FIX: no global exception filter existed before this. Every error handled
// here, regardless of source, now gets `success`, `error_code`, and `retryable`
// added on top of whatever fields already existed — nothing already being sent
// is removed or renamed, so existing frontend code that reads `.message` /
// `.statusCode` keeps working exactly as before.
//
// Unexpected/internal errors (raw DB errors, uncaught exceptions from a
// microservice) are masked with a generic message and a stable SERVICE_ERROR
// code — the real detail still goes to the server log via Logger, it's just
// never sent to the client, to avoid leaking internal schema/query details.
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionsHandler');

  private static readonly ERROR_CODE_BY_STATUS: Record<number, string> = {
    400: 'BAD_REQUEST',
    401: 'UNAUTHORIZED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CONFLICT',
    429: 'RATE_LIMITED',
    503: 'SERVICE_UNAVAILABLE',
  };

  // Unlike most 4xx errors, a rate-limited request should be retried after
  // backing off — retrying an auth/validation failure without changing
  // anything won't help, but retrying after a 429 genuinely can.
  // GAP FIX: 503 added — verifySupabaseUser now throws a real
  // ServiceUnavailableException when auth.getUser() fails at the network
  // layer (not the token being invalid); that case should be retried,
  // unlike a genuine 401.
  private static readonly RETRYABLE_STATUSES = new Set([429, 503]);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // Case 1: a real NestJS HttpException (RolesGuard, deliberate
    // BadRequestException in a controller, etc.) — preserve its exact
    // existing response body, just add the new fields on top.
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      const baseBody =
        typeof exceptionResponse === 'object' && exceptionResponse !== null
          ? exceptionResponse
          : { statusCode: status, message: exceptionResponse };

      // Prefer an error_code the exception already set for itself (e.g. a
      // guard throwing a specific, deliberate reason) — fall back to the
      // generic status-based mapping for everything that doesn't.
      const ownErrorCode = (baseBody as any)?.error_code;
      const errorCode =
        ownErrorCode ||
        AllExceptionsFilter.ERROR_CODE_BY_STATUS[status] ||
        'HTTP_ERROR';

      this.logger.warn(
        `[${request.method} ${request.url}] ${status} ${errorCode}`,
      );

      response.status(status).json({
        ...baseBody,
        success: false,
        error_code: errorCode,
        retryable: AllExceptionsFilter.RETRYABLE_STATUSES.has(status),
      });
      return;
    }

    // Case 2: an error that already carries its own deliberate status code
    // (e.g. a microservice threw `new RpcException({ statusCode: 409, message: '...' })`)
    // — this was an intentional, safe, client-facing message, so preserve it
    // exactly, same as today, just with the new fields added.
    const explicitStatus =
      (exception as any)?.statusCode ??
      (exception as any)?.response?.statusCode ??
      (exception as any)?.error?.statusCode;
    const explicitMessage =
      (exception as any)?.message ??
      (exception as any)?.response?.message ??
      (exception as any)?.error?.message;

    if (typeof explicitStatus === 'number' && explicitMessage) {
      this.logger.warn(
        `[${request.method} ${request.url}] ${explicitStatus} (explicit)`,
      );

      response.status(explicitStatus).json({
        statusCode: explicitStatus,
        message: explicitMessage,
        success: false,
        error_code:
          AllExceptionsFilter.ERROR_CODE_BY_STATUS[explicitStatus] ||
          'REQUEST_ERROR',
        retryable: false,
      });
      return;
    }

    // Case 3: everything else — unexpected internal errors, raw RpcException
    // strings, DB errors bubbling up. Matches today's existing behavior
    // (generic 500), just now with real structure. Full detail is logged
    // server-side only.
    const rawMessage = (exception as any)?.message ?? String(exception);
    this.logger.error(
      `[${request.method} ${request.url}] Unhandled exception: ${rawMessage}`,
      (exception as any)?.stack,
    );

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message:
        'Something went wrong processing your request. Please try again.',
      success: false,
      error_code: 'SERVICE_ERROR',
      retryable: true,
    });
  }
}
