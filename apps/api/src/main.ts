// apps/api/src/main.ts
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ApiModule } from './api.module'; // ✅ Fixed import from AppModule to ApiModule
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { IdempotencyInterceptor } from './interceptors/idempotency.interceptor';
import { ActionLogInterceptor } from './interceptors/action-log.interceptor';

async function bootstrap() {
  const app = await NestFactory.create(ApiModule); // ✅ Using the correct module

  // 1. Set a global prefix so all routes start with http://localhost:3000/api/...
  app.setGlobalPrefix('api');

  // 1b. Standardize every error response (success/error_code/retryable added
  // on top of existing fields — see filters/all-exceptions.filter.ts).
  app.useGlobalFilters(new AllExceptionsFilter());

  // 1c. Opt-in request deduplication via an `Idempotency-Key` header — see
  // interceptors/idempotency.interceptor.ts. No-op unless a caller sends it.
  // 1d. Audit trail for every mutating request — see
  // interceptors/action-log.interceptor.ts.
  app.useGlobalInterceptors(new IdempotencyInterceptor(), new ActionLogInterceptor());

  // 2. Enable CORS so Maxene's frontend can actually talk to this Gateway
  app.enableCors({
    origin: '*',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });

  // 3. Swagger/OpenAPI docs — decorator-only, no ValidationPipe, so this
  // cannot change any request/response behavior.
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Pawsitive API Gateway')
    .setDescription('HTTP contract for all Gateway endpoints consumed by the frontend')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api-docs', app, document);

  // 4. Start the Gateway on the port specified in .env, or default to 3000
  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`🚀 API Gateway is running on: http://localhost:${port}/api`);
  console.log(`📘 Swagger docs available at: http://localhost:${port}/api-docs`);
}
bootstrap();