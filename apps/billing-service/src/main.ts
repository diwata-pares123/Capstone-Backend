import { NestFactory } from '@nestjs/core';
import type { MicroserviceOptions } from '@nestjs/microservices';
import { Transport } from '@nestjs/microservices';
import { BillingServiceModule } from './billing-service.module'; // <-- Corrected import

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    BillingServiceModule, // <-- Corrected module class
    {
      transport: Transport.TCP,
      options: {
        host: '0.0.0.0',
        port: 3004,
      },
    },
  );
  await app.listen();
  console.log('💳 Billing Microservice is listening on TCP Port 3004');
}
bootstrap();
