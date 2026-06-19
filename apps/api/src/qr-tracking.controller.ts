import { Controller, Post, Patch, Get, Param, Body, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

// Using an array preserves backwards compatibility for old paths while enabling new ones
@Controller(['qr-tracking', 'tracking'])
@UseGuards(RolesGuard)
export class QrGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  // =====================================
  // SPRINT 5 & CONTRACT NEW ENDPOINTS
  // =====================================

  // POST /api/tracking/scan-kennel
  @Post('scan-kennel')
  @Roles(1, 2, 3) // Business Owner, Front Desk, Attendant
  async scanKennel(@Request() req: any, @Body() body: { kennel_id: string }) {
    return this.qrClient.send(
      { cmd: 'scan_kennel' }, 
      { token: req.user.access_token, ...body }
    );
  }

  // POST /api/tracking/activity (Quick-Tap Activity Log)
  @Post('activity')
  @Roles(1, 2, 3) // Attendants log the activities
  async logActivity(@Request() req: any, @Body() body: any) {
    return this.qrClient.send(
      { cmd: 'log_activity' }, 
      { token: req.user.access_token, ...body }
    );
  }

  // PATCH /api/tracking/status (Service Status Pipeline Update)
  @Patch('status')
  @Roles(1, 2, 3) // Staff manages the ITIL service pipeline status
  async updateStatus(@Request() req: any, @Body() body: { service_request_id: string; new_status: string }) {
    return this.qrClient.send(
      { cmd: 'update_status' }, 
      { token: req.user.access_token, ...body }
    );
  }

  // GET /api/tracking/feed/:pet_id (Activity Feed Initialization)
  @Get('feed/:pet_id')
  @Roles(1, 2, 4) // Business Owner, Front Desk, and the Pet Owner themselves
  async getActivityFeed(@Request() req: any, @Param('pet_id') petId: string) {
    return this.qrClient.send(
      { cmd: 'get_activity_feed' }, 
      { token: req.user.access_token, pet_id: petId }
    );
  }

  // =====================================
  // GAP FIX: Create Pet Profile (Sprint 3)
  // =====================================
  @Post('core/pets')
  @Roles(1, 2, 4) 
  async createPet(@Request() req: any, @Body() petData: any) {
    return this.qrClient.send(
      { cmd: 'create_pet' }, 
      { token: req.user.access_token, ownerId: req.user.user_id, ...petData }
    );
  }

  // =====================================
  // SPRINT 2 ENDPOINTS (UNTOUCHED)
  // =====================================
  @Post('generate')
  @Roles(1, 2)
  async generateQr(@Request() req: any, @Body('pet_id') petId: string) {
    return this.qrClient.send({ cmd: 'generate_qr' }, { token: req.user.access_token, petId });
  }

  @Get('lookup/:qr_string')
  @Roles(1, 2, 3)
  async lookupQr(@Request() req: any, @Param('qr_string') qrString: string) {
    return this.qrClient.send({ cmd: 'lookup_qr' }, { token: req.user.access_token, qrString });
  }

  @Post('check-in')
  @Roles(1, 2)
  async processCheckIn(
    @Request() req: any, 
    @Body('qr_string') qrString: string,
    @Body('service_request_id') serviceRequestId: string
  ) {
    return this.qrClient.send(
      { cmd: 'process_check_in' }, 
      { token: req.user.access_token, qrString, serviceRequestId }
    );
  }
}