// apps/api/src/main.ts
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ApiModule } from './api.module'; // ✅ Fixed import from AppModule to ApiModule
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { IdempotencyInterceptor } from './interceptors/idempotency.interceptor';
import { ActionLogInterceptor } from './interceptors/action-log.interceptor';
import { correlationIdMiddleware } from './interceptors/correlation-id.interceptor';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(ApiModule); // ✅ Using the correct module

  // GAP FIX: no body-size override existed anywhere, so every request ran
  // on Express's default JSON limit (100kb). Any endpoint accepting a
  // base64-embedded image (Promotions' image field, pets' photo_url) can
  // exceed that on an ordinary photo — base64 adds ~33% on top of an
  // already-sizable file. Frontend now compresses images before sending,
  // so this is a safety net, not the primary fix, but it covers every
  // current and future base64-image field at once rather than one DTO at
  // a time.
  app.useBodyParser('json', { limit: '5mb' });
  app.useBodyParser('urlencoded', { limit: '5mb', extended: true });

  // 0. GAP FIX: security headers — helmet was an installed dependency but
  // never actually applied. CSP disabled specifically: helmet's default
  // Content-Security-Policy is known to block Swagger UI's inline
  // scripts/styles, which would silently break /api-docs in a browser (not
  // something an API-level test would ever catch). Every other real header
  // (X-Frame-Options, X-Content-Type-Options, HSTS, etc.) is still applied.
  app.use(helmet({ contentSecurityPolicy: false }));

  // 0b. GAP FIX: correlation ID per request, logged on every Gateway log
  // line for that request and returned in the X-Correlation-Id response
  // header — see interceptors/correlation-id.interceptor.ts for why this
  // is scoped to the Gateway only, not threaded into the microservices, and
  // why it's plain middleware (registered here, before guards run) instead
  // of a NestJS interceptor (which would miss every guard-rejected request).
  app.use(correlationIdMiddleware);

  // 1. Set a global prefix so all routes start with http://localhost:3000/api/...
  app.setGlobalPrefix('api');

  // 1b. Standardize every error response (success/error_code/retryable added
  // on top of existing fields — see filters/all-exceptions.filter.ts).
  app.useGlobalFilters(new AllExceptionsFilter());

  // 1c. Opt-in request deduplication via an `Idempotency-Key` header — see
  // interceptors/idempotency.interceptor.ts. No-op unless a caller sends it.
  // 1d. Audit trail for every mutating request — see
  // interceptors/action-log.interceptor.ts.
  app.useGlobalInterceptors(
    new IdempotencyInterceptor(),
    new ActionLogInterceptor(),
  );

  // 1e. GAP FIX: framework-level input validation — previously zero, DTOs
  // were decorator-only for Swagger docs with nothing enforcing them at
  // runtime. whitelist strips unknown properties instead of hard-rejecting
  // (lower risk of breaking an existing caller sending harmless extra
  // fields); forbidNonWhitelisted intentionally left off for the same
  // reason. A validation failure throws BadRequestException, which
  // AllExceptionsFilter already handles like any other HttpException.
  // enableImplicitConversion: without it, a numeric field sent as a string
  // (e.g. "quantity": "5", which some frontend form/query code does) would
  // get rejected even though it worked fine before this pipe existed. With
  // it, a genuinely convertible value still passes; only a truly invalid
  // value (e.g. "not-a-number") gets rejected.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // 2. Enable CORS so Maxene's frontend can actually talk to this Gateway.
  // GAP FIX: origin: '*' combined with credentials: true is both invalid
  // (browsers refuse to honor a credentialed wildcard-origin response —
  // the combination silently does nothing useful) and, read on its own
  // merit, means literally any website can call this API from a user's
  // browser. Auth here is Bearer-token-only (RolesGuard reads
  // Authorization headers, not cookies — confirmed nothing in this
  // codebase sets/reads a session cookie), so credentials: true was
  // never actually needed; dropped rather than kept to "fix" a
  // combination that didn't need to exist. origin is now the real known
  // frontend origin(s), configurable via FRONTEND_URL so a future
  // deployed domain is a .env change, not a code change — defaults to
  // the Capstone-Frontend Vite dev server (no server.port override in
  // its vite.config.js, so 5173 is Vite's real default, not a guess).
  // GAP FIX: the FE's own CI (deploy-for-testing, e2e-smoke.yml) creates a
  // real test deployment on every push, always at a fresh, randomly-
  // generated capstone-frontend-prod-<hash>-pawsitive-pet-hotel.vercel.app
  // URL -- confirmed live, no fixed string in FRONTEND_URL could ever
  // match it. Allowing this one project's own Vercel preview pattern
  // (not *.vercel.app broadly -- that would accept any Vercel-hosted
  // site, not just this project's own test deployments) lets that CI's
  // smoke tests reach this API the same way the real deployed site does.
  const vercelPreviewPattern =
    /^https:\/\/capstone-frontend-prod-[a-z0-9]+-pawsitive-pet-hotel\.vercel\.app$/;
  const allowedOrigins = new Set(
    (process.env.FRONTEND_URL || 'http://localhost:5173').split(','),
  );
  app.enableCors({
    origin: (origin, callback) => {
      if (
        !origin ||
        allowedOrigins.has(origin) ||
        vercelPreviewPattern.test(origin)
      ) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
  });

  // 3. Swagger/OpenAPI docs — DTOs are now enforced by the global
  // ValidationPipe above (see 1e), not decorator-only anymore.
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Pawsitive API Gateway')
    .setDescription(
      'HTTP contract for all Gateway endpoints consumed by the frontend',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api-docs', app, document);

  // 4. Start the Gateway on the port specified in .env, or default to 3000
  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`🚀 API Gateway is running on: http://localhost:${port}/api`);
  console.log(
    `📘 Swagger docs available at: http://localhost:${port}/api-docs`,
  );
}
bootstrap().catch((err) => {
  console.error('Fatal error during Gateway startup:', err);
  process.exit(1);
});
