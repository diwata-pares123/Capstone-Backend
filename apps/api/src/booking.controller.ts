import { Controller, Post, Body, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller('booking')
@UseGuards(RolesGuard)
export class BookingGatewayController {
  // Inject the TCP proxy configuration for the Booking microservice (Port 3001)
  constructor(
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
  ) {}

  @Post('waiver')
  @Roles(1, 2, 4) // Allowed Roles: Business Owner, Front Desk, Pet Owner
  async submitWaiver(
    @Request() req: any,
    @Body('pet_id') petId: string,
    @Body('waiver_content') waiverContent: string,
    @Body('signature_data') signatureData: string,
  ) {
    // Forward the payload down to the Booking microservice via TCP
    return this.bookingClient.send(
      { cmd: 'submit_waiver' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id, // Safe extraction from the verified JWT payload
        petId,
        waiverContent,
        signatureData,
      },
    );
  }
}