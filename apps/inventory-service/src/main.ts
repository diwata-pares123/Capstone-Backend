import { NestFactory } from '@nestjs/core';
import type { MicroserviceOptions } from '@nestjs/microservices';
import { Transport } from '@nestjs/microservices';
import { InventoryServiceModule } from './inventory-service.module'; // <-- Corrected import

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    InventoryServiceModule, // <-- Corrected module class
    {
      transport: Transport.TCP,
      options: {
        host: '0.0.0.0', // <-- FIX: Changed from 127.0.0.1 to 0.0.0.0
        port: 3003,
      },
    },
  );
  await app.listen();
  console.log('📦 Inventory Microservice is listening on TCP Port 3003');
}
bootstrap();
