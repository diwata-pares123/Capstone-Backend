import { Module } from '@nestjs/common';
import { QrTrackingController } from './qr-tracking.controller';
import { QrTrackingService } from './qr-tracking.service';

@Module({
  imports: [],
  controllers: [QrTrackingController],
  providers: [QrTrackingService],
})
export class QrTrackingModule {}
