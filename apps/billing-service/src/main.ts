import { NestFactory } from '@nestjs/core';
import { Transport, MicroserviceOptions } from '@nestjs/microservices';
import { BillingServiceModule } from './billing-service.module'; // <-- Corrected import

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    BillingServiceModule, // <-- Corrected module class
    {
      transport: Transport.TCP,
      options: {
        host: '127.0.0.1',
        port: 3004, 
      },
    },
  );
  await app.listen();
  console.log('💳 Billing Microservice is listening on TCP Port 3004');
}
bootstrap();