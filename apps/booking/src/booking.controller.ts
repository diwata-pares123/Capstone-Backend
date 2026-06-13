import { Controller, Post, Body, UseGuards, Request } from '@nestjs/common';
import { BookingService } from './booking.service';
import { RolesGuard, Roles } from '@app/common'; // <-- Removed SupabaseFactory here

@Controller('booking')
export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

  @Post('waiver')
  @UseGuards(RolesGuard)
  @Roles(1, 2, 4) // Business Owner, Front Desk, and Pet Owner can file waivers
  async submitWaiver(
    @Request() req: any,
    @Body('pet_id') petId: string,
    @Body('waiver_content') waiverContent: string,
    @Body('signature_data') signatureData: string
  ) {
    // req.user.user_id is safely pulled from the validated JWT by our RBAC guard
    return this.bookingService.fileDigitalWaiver(req.user.access_token, petId, req.user.user_id, waiverContent, signatureData);
  }
}