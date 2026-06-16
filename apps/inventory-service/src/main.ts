import { NestFactory } from '@nestjs/core';
import { Transport, MicroserviceOptions } from '@nestjs/microservices';
import { InventoryServiceModule } from './inventory-service.module'; // <-- Corrected import

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    InventoryServiceModule, // <-- Corrected module class
    {
      transport: Transport.TCP,
      options: {
        host: '127.0.0.1',
        port: 3003, 
      },
    },
  );
  await app.listen();
  console.log('📦 Inventory Microservice is listening on TCP Port 3003');
}
bootstrap();