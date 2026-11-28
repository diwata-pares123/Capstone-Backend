// apps/booking/src/main.ts
import { NestFactory } from '@nestjs/core';
import type { MicroserviceOptions } from '@nestjs/microservices';
import { Transport } from '@nestjs/microservices';
import { BookingModule } from './booking.module';

async function bootstrap() {
  // Create a TCP Microservice instead of a standard HTTP app
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    BookingModule,
    {
      transport: Transport.TCP,
      options: {
        host: '0.0.0.0',
        port: 3001, // API Gateway talks to Booking Service here
      },
    },
  );
  await app.listen();
  console.log('Booking Microservice is listening on TCP Port 3001');
}
bootstrap();
