// apps/qr-tracking/src/main.ts
import { NestFactory } from '@nestjs/core';
import type { MicroserviceOptions } from '@nestjs/microservices';
import { Transport } from '@nestjs/microservices';
import { QrTrackingModule } from './qr-tracking.module';

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    QrTrackingModule,
    {
      transport: Transport.TCP,
      options: {
        host: '0.0.0.0',
        port: 3002, // Internal TCP port specifically for QR
      },
    },
  );
  await app.listen();
  console.log('QR Tracking Microservice is listening on TCP port 3002');
}
bootstrap();
