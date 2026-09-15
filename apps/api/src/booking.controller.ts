import { Controller, Post, Get, Patch, Body, Param, Query, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller('booking')
@UseGuards(RolesGuard)
export class BookingGatewayController {
  constructor(
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
  ) {}

  // =====================================
  // SPRINT 2: EXISTING ENDPOINTS
  // =====================================
  @Post('waiver')
  @Roles(1, 2, 4) 
  async submitWaiver(
    @Request() req: any,
    @Body('booking_id') bookingId: string, 
    @Body('pet_id') petId: string,
    @Body('waiver_content') waiverContent: string,
    @Body('signature_data') signatureData: string,
  ) {
    return this.bookingClient.send(
      { cmd: 'submit_waiver' },
      { token: req.user.access_token, ownerId: req.user.user_id, bookingId, petId, waiverContent, signatureData },
    );
  }

  @Get('kennels/availability')
  @Roles(1, 2)
  async checkAvailability() {
    return this.bookingClient.send({ cmd: 'check_kennel_availability' }, {});
  }

  // =====================================
  // SPRINT 3: SCHEDULING & MANAGEMENT
  // =====================================
  @Get('availability')
  @Roles(1, 2, 4)
  async checkSlotAvailability(@Query('date') date: string, @Query('service_type') serviceType: string) {
    return this.bookingClient.send({ cmd: 'check_slot_availability' }, { date, serviceType });
  }

  @Post('submit')
  @Roles(1, 2, 4)
  async submitBooking(@Request() req: any, @Body() body: any) {
    return this.bookingClient.send(
      { cmd: 'submit_booking' }, 
      { token: req.user.access_token, ownerId: req.user.user_id, ...body }
    );
  }

  @Get('manage/list')
  @Roles(1, 2)
  async getBookingList(@Request() req: any, @Query('date') date?: string) {
    return this.bookingClient.send({ cmd: 'get_booking_list' }, { token: req.user.access_token, date });
  }

  // GAP FIX: Pet Owner's own bookings (manage/list above is staff-only)
  @Get('my-bookings')
  @Roles(1, 2, 4)
  async getMyBookings(@Request() req: any) {
    return this.bookingClient.send(
      { cmd: 'get_my_bookings' },
      { token: req.user.access_token, ownerId: req.user.user_id }
    );
  }

  @Patch('manage/:booking_id/confirm')
  @Roles(1, 2)
  async confirmBooking(@Request() req: any, @Param('booking_id') bookingId: string) {
    return this.bookingClient.send(
      { cmd: 'confirm_booking' }, 
      { token: req.user.access_token, bookingId }
    );
  }

  @Patch('manage/:booking_id/cancel')
  @Roles(1, 2, 4)
  async cancelBooking(@Request() req: any, @Param('booking_id') bookingId: string) {
    return this.bookingClient.send(
      { cmd: 'cancel_booking' }, 
      { token: req.user.access_token, bookingId }
    );
  }

  @Patch('manage/:booking_id/reschedule')
  @Roles(1, 2, 4)
  async rescheduleBooking(@Request() req: any, @Param('booking_id') bookingId: string, @Body() body: any) {
    return this.bookingClient.send(
      { cmd: 'reschedule_booking' }, 
      { token: req.user.access_token, bookingId, ...body }
    );
  }
}