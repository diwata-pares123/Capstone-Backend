import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { QrTrackingService } from './qr-tracking.service';

@Controller()
export class QrTrackingController {
  constructor(private readonly qrTrackingService: QrTrackingService) {}

  // --- SPRINT 3 GAP FIX ---
  @MessagePattern({ cmd: 'create_pet' })
  async createPet(@Payload() data: any) {
    return this.qrTrackingService.createPetProfile(data);
  }

  // --- SPRINT 2 ---
  @MessagePattern({ cmd: 'generate_qr' })
  async generateQr(@Payload() data: { token: string; petId: string }) {
    return this.qrTrackingService.generatePetQrCode(data.token, data.petId);
  }

  @MessagePattern({ cmd: 'lookup_qr' })
  async lookupQr(@Payload() data: { token: string; qrString: string }) {
    return this.qrTrackingService.lookupPetByQr(data.token, data.qrString);
  }

  @MessagePattern({ cmd: 'process_check_in' })
  async processCheckIn(@Payload() data: { token: string; qrString: string; serviceRequestId: string }) {
    return this.qrTrackingService.masterCheckInWorkflow(data.token, data.qrString, data.serviceRequestId);
  }
}