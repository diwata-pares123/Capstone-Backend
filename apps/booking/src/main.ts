// apps/booking/src/main.ts
import { NestFactory } from '@nestjs/core';
import { Transport, MicroserviceOptions } from '@nestjs/microservices';
import { BookingModule } from './booking.module';

async function bootstrap() {
  // Create a TCP Microservice instead of a standard HTTP app
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    BookingModule,
    {
      transport: Transport.TCP,
      options: {
        host: '127.0.0.1',
        port: 3001, // API Gateway talks to Booking Service here
      },
    },
  );
  await app.listen();
  console.log('Booking Microservice is listening on TCP Port 3001');
}
bootstrap();