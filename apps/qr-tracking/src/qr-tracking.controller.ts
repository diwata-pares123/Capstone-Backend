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

  // =====================================
  // SPRINT 5: TRACKING & ACTIVITY LOGS
  // =====================================
  
  @MessagePattern({ cmd: 'scan_kennel' })
  async scanKennel(@Payload() data: { token: string; kennel_id: string }) {
    return this.qrTrackingService.scanKennel(data);
  }

  @MessagePattern({ cmd: 'log_activity' })
  async logActivity(@Payload() data: any) {
    return this.qrTrackingService.logActivity(data);
  }

  @MessagePattern({ cmd: 'update_status' })
  async updateStatus(@Payload() data: { token: string; service_request_id: string; new_status: string }) {
    return this.qrTrackingService.updateStatus(data);
  }

  @MessagePattern({ cmd: 'get_activity_feed' })
  async getActivityFeed(@Payload() data: { token: string; pet_id: string }) {
    return this.qrTrackingService.getActivityFeed(data);
  }
}