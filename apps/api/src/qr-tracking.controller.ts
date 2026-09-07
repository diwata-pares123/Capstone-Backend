import { Controller, Post, Patch, Get, Param, Body, Query, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller() // Base route for absolute precision
@UseGuards(RolesGuard)
export class QrGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  // =====================================
  // SPRINT 6: FEEDBACK SYSTEM
  // =====================================
  @Post('feedback')
  @Roles(1, 2, 4) // Pet Owner
  async submitFeedback(@Request() req: any, @Body() body: any) {
    return this.qrClient.send({ cmd: 'submit_feedback' }, { token: req.user.access_token, ...body });
  }

  @Get('feedback')
  @Roles(1, 2) // Business Owner, Front Desk
  async getFeedback(@Request() req: any, @Query('limit') limit?: number) {
    return this.qrClient.send({ cmd: 'get_feedback' }, { token: req.user.access_token, limit: limit || 50 });
  }

  // =====================================
  // SPRINT 6: REPORTS & DASHBOARD
  // =====================================
  @Post('reports/daily-activity')
  @Roles(1, 2)
  async getDailyActivity(@Request() req: any, @Body() body: { target_date: string }) {
    return this.qrClient.send({ cmd: 'get_daily_activity' }, { token: req.user.access_token, target_date: body.target_date });
  }

  @Post('reports/sla-compliance')
  @Roles(1, 2)
  async getSlaCompliance(@Request() req: any, @Body() body: { month: string; year: string }) {
    return this.qrClient.send({ cmd: 'get_sla_compliance' }, { token: req.user.access_token, month: body.month, year: body.year });
  }

  @Post('dashboard/executive')
  @Roles(1) // Business Owner ONLY
  async getExecutiveDashboard(@Request() req: any, @Body() body: { month: string; year: string }) {
    return this.qrClient.send({ cmd: 'get_executive_dashboard' }, { token: req.user.access_token, month: body.month, year: body.year });
  }

  // =====================================
  // SPRINT 5 & SPRINT 2 ENDPOINTS
  // =====================================
  @Post('tracking/scan-kennel')
  @Roles(1, 2, 3) 
  async scanKennel(@Request() req: any, @Body() body: { kennel_id: string }) {
    return this.qrClient.send({ cmd: 'scan_kennel' }, { token: req.user.access_token, ...body });
  }

  @Post('tracking/activity')
  @Roles(1, 2, 3) 
  async logActivity(@Request() req: any, @Body() body: any) {
    return this.qrClient.send({ cmd: 'log_activity' }, { token: req.user.access_token, ...body });
  }

  @Patch('tracking/status')
  @Roles(1, 2, 3) 
  async updateStatus(@Request() req: any, @Body() body: { service_request_id: string; new_status: string }) {
    return this.qrClient.send({ cmd: 'update_status' }, { token: req.user.access_token, ...body });
  }

  @Get('tracking/feed/:pet_id')
  @Roles(1, 2, 4) 
  async getActivityFeed(@Request() req: any, @Param('pet_id') petId: string) {
    return this.qrClient.send({ cmd: 'get_activity_feed' }, { token: req.user.access_token, pet_id: petId });
  }

  @Post('qr-tracking/core/pets') // Preserving your exact gap-fix path from earlier
  @Roles(1, 2, 4)
  async createPet(@Request() req: any, @Body() petData: any) {
    return this.qrClient.send({ cmd: 'create_pet' }, { token: req.user.access_token, ownerId: req.user.user_id, ...petData });
  }

  @Get('qr-tracking/core/pets') // GAP FIX: list the logged-in Pet Owner's own pets (real UUIDs)
  @Roles(1, 2, 4)
  async getMyPets(@Request() req: any) {
    return this.qrClient.send({ cmd: 'get_my_pets' }, { token: req.user.access_token, ownerId: req.user.user_id });
  }

  @Post('tracking/generate')
  @Roles(1, 2)
  async generateQr(@Request() req: any, @Body('pet_id') petId: string) {
    return this.qrClient.send({ cmd: 'generate_qr' }, { token: req.user.access_token, petId });
  }

  @Get('tracking/lookup/:qr_string')
  @Roles(1, 2, 3)
  async lookupQr(@Request() req: any, @Param('qr_string') qrString: string) {
    return this.qrClient.send({ cmd: 'lookup_qr' }, { token: req.user.access_token, qrString });
  }

  @Post('tracking/check-in')
  @Roles(1, 2)
  async processCheckIn(@Request() req: any, @Body('qr_string') qrString: string, @Body('service_request_id') serviceRequestId: string) {
    return this.qrClient.send({ cmd: 'process_check_in' }, { token: req.user.access_token, qrString, serviceRequestId });
  }
}