// apps/api/src/main.ts
import { NestFactory } from '@nestjs/core';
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

  // 3. Start the Gateway on the port specified in .env, or default to 3000
  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`🚀 API Gateway is running on: http://localhost:${port}/api`);
}
bootstrap();