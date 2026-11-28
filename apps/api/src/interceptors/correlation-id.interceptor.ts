import { Logger } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';

// GAP FIX: no way to trace one request through the Gateway's own logs
// before this — every log line for a request was indistinguishable from
// any other concurrent request's lines. Scoped to the Gateway only (not
// threaded into the 4 microservices) — see the design discussion in
// today's session for why: this session's actual debugging never needed
// cross-service correlation (every real bug was root-caused from a single
// service's own logs), so building the ~50-call-site thread-through now
// would be solving a problem this project hasn't actually hit. Adding it
// later is cheap — one more field on the same `token` pattern already used
// in every Gateway controller's .send() calls.
//
// Built as plain Express middleware (applied directly via app.use(), same
// as helmet below), not a NestJS interceptor — interceptors run AFTER
// guards in Nest's pipeline, so a request rejected by RolesGuard,
// ThrottlerGuard, or ConfirmationGuard would never reach one, silently
// missing the correlation ID for exactly the error cases most worth
// tracing. Middleware runs first, unconditionally, for every request.
//
// Reuses the caller's own X-Correlation-Id if they send one (lets a
// frontend tie its own trace to this backend's logs); generates a fresh
// UUID otherwise. Always returned in the response header so it can be
// referenced in a bug report. Logs completion via the response's own
// 'finish' event, which fires regardless of whether the request succeeded,
// was rejected by a guard, or threw — so nothing goes untraced.
const logger = new Logger('Correlation');

export function correlationIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const correlationId =
    (req.headers['x-correlation-id'] as string) || randomUUID();
  (req as any).correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);

  const method = req.method;
  const url = req.originalUrl || req.url;
  logger.log(`[${correlationId}] -> ${method} ${url}`);

  res.on('finish', () => {
    logger.log(`[${correlationId}] <- ${method} ${url} ${res.statusCode}`);
  });

  next();
}
