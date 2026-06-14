import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config'; // <-- 1. Import ConfigModule
import { QrTrackingController } from './qr-tracking.controller';
import { QrTrackingService } from './qr-tracking.service';

@Module({
  imports: [
    // 2. Add this so the microservice reads your root .env file
    ConfigModule.forRoot({ isGlobal: true }), 
  ],
  controllers: [QrTrackingController],
  providers: [QrTrackingService],
})
export class QrTrackingModule {}