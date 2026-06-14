// apps/api/src/booking.controller.ts
import { Controller, Post, Get, Body, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller('booking')
@UseGuards(RolesGuard)
export class BookingGatewayController {
  constructor(
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
  ) {}

  // =====================================
  // 1. File Digital Waiver (FIXED)
  // =====================================
  @Post('waiver')
  @Roles(1, 2, 4) // Business Owner, Front Desk, Pet Owner
  async submitWaiver(
    @Request() req: any,
    @Body('booking_id') bookingId: string, // <-- Added this fix!
    @Body('pet_id') petId: string,
    @Body('waiver_content') waiverContent: string,
    @Body('signature_data') signatureData: string,
  ) {
    return this.bookingClient.send(
      { cmd: 'submit_waiver' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        bookingId, // <-- Added this fix!
        petId,
        waiverContent,
        signatureData,
      },
    );
  }

  // =====================================
  // 2. Check Kennel Availability
  // =====================================
  @Get('kennels/availability')
  @Roles(1, 2)
  async checkAvailability() {
    return this.bookingClient.send({ cmd: 'check_kennel_availability' }, {});
  }
}