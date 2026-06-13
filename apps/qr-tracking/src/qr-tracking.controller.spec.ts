import { Test, TestingModule } from '@nestjs/testing';
import { QrTrackingController } from './qr-tracking.controller';
import { QrTrackingService } from './qr-tracking.service';

describe('QrTrackingController', () => {
  let qrTrackingController: QrTrackingController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [QrTrackingController],
      providers: [QrTrackingService],
    }).compile();

    qrTrackingController = app.get<QrTrackingController>(QrTrackingController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(qrTrackingController.getHello()).toBe('Hello World!');
    });
  });
});
