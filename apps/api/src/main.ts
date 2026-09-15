// apps/api/src/main.ts
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ApiModule } from './api.module'; // ✅ Fixed import from AppModule to ApiModule

async function bootstrap() {
  const app = await NestFactory.create(ApiModule); // ✅ Using the correct module

  // 1. Set a global prefix so all routes start with http://localhost:3000/api/...
  app.setGlobalPrefix('api');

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