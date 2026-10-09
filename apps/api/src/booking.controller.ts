import { Controller, Post, Get, Patch, Body, Param, Query, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { RolesGuard, Roles, ConfirmationGuard, RequiresConfirmation } from '@app/common';
import { SubmitWaiverDto } from './dto/booking/submit-waiver.dto';
import { SubmitBookingDto } from './dto/booking/submit-booking.dto';
import { RescheduleBookingDto } from './dto/booking/reschedule-booking.dto';
import { ConfirmActionDto } from './dto/shared/confirm-action.dto';
import {
  SubmitWaiverResponseDto,
  CheckKennelAvailabilityResponseDto,
  CheckSlotAvailabilityResponseDto,
  SubmitBookingResponseDto,
  GetBookingListResponseDto,
  GetMyBookingsResponseDto,
  ConfirmBookingResponseDto,
  CancelBookingResponseDto,
  RescheduleBookingResponseDto,
} from './dto/booking/booking-responses.dto';

@ApiTags('Booking')
@ApiBearerAuth()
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
  @ApiOperation({ summary: 'File a digital waiver for a booking' })
  @ApiResponse({ status: 201, type: SubmitWaiverResponseDto })
  async submitWaiver(
    @Request() req: any,
    @Body() body: SubmitWaiverDto,
  ) {
    const { booking_id: bookingId, pet_id: petId, waiver_content: waiverContent, signature_data: signatureData } = body;
    return this.bookingClient.send(
      { cmd: 'submit_waiver' },
      { token: req.user.access_token, ownerId: req.user.user_id, bookingId, petId, waiverContent, signatureData },
    );
  }

  @Get('kennels/availability')
  @Roles(1, 2)
  @ApiOperation({ summary: 'Check current kennel occupancy/availability counts' })
  @ApiResponse({ status: 200, type: CheckKennelAvailabilityResponseDto })
  async checkAvailability(@Request() req: any) {
    return this.bookingClient.send({ cmd: 'check_kennel_availability' }, { token: req.user.access_token });
  }

  // =====================================
  // SPRINT 3: SCHEDULING & MANAGEMENT
  // =====================================
  @Get('availability')
  @Roles(1, 2, 4)
  @ApiOperation({ summary: 'Check available time slots for a given date and service type' })
  @ApiQuery({ name: 'date', example: '2026-06-20' })
  @ApiQuery({ name: 'service_type', example: 'grooming' })
  @ApiResponse({ status: 200, type: CheckSlotAvailabilityResponseDto })
  async checkSlotAvailability(@Request() req: any, @Query('date') date: string, @Query('service_type') serviceType: string) {
    return this.bookingClient.send({ cmd: 'check_slot_availability' }, { token: req.user.access_token, date, serviceType });
  }

  @Post('submit')
  @Roles(1, 2, 4)
  @ApiOperation({ summary: 'Submit a new booking request' })
  @ApiResponse({ status: 201, type: SubmitBookingResponseDto })
  async submitBooking(@Request() req: any, @Body() body: SubmitBookingDto) {
    return this.bookingClient.send(
      { cmd: 'submit_booking' },
      { token: req.user.access_token, ownerId: req.user.user_id, ...body }
    );
  }

  @Get('manage/list')
  @Roles(1, 2, 3, 5) // Business Owner, Front Desk, Manager see everything; Attendant/Groomer (3) sees only bookings assigned to them — enforced by RLS (db/09_attendant_own_bookings_read.sql), not filtered here, same pattern as Manager's own scoped policy (db/07_manager_booking_read.sql)
  @ApiOperation({ summary: 'Fetch the front-desk calendar/list of bookings (staff only, paginated, page 1/20 by default). Business Owner/Front Desk/Manager see all bookings; Attendant/Groomer see only bookings assigned to them.' })
  @ApiQuery({ name: 'date', required: false, example: '2026-06-20' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetBookingListResponseDto })
  async getBookingList(@Request() req: any, @Query('date') date?: string, @Query('page') page?: string, @Query('page_size') pageSize?: string) {
    return this.bookingClient.send({ cmd: 'get_booking_list' }, { token: req.user.access_token, date, page, pageSize });
  }

  // GAP FIX: Pet Owner's own bookings (manage/list above is staff-only)
  @Get('my-bookings')
  @Roles(1, 2, 4)
  @ApiOperation({ summary: "Fetch the logged-in Pet Owner's own bookings (paginated, page 1/20 by default)" })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetMyBookingsResponseDto })
  async getMyBookings(@Request() req: any, @Query('page') page?: string, @Query('page_size') pageSize?: string) {
    return this.bookingClient.send(
      { cmd: 'get_my_bookings' },
      { token: req.user.access_token, ownerId: req.user.user_id, page, pageSize }
    );
  }

  @Patch('manage/:booking_id/confirm')
  @Roles(1, 2)
  @ApiOperation({ summary: 'Confirm a pending booking (generates ITIL service request + email)' })
  @ApiResponse({ status: 200, type: ConfirmBookingResponseDto })
  async confirmBooking(@Request() req: any, @Param('booking_id') bookingId: string) {
    return this.bookingClient.send(
      { cmd: 'confirm_booking' },
      { token: req.user.access_token, bookingId }
    );
  }

  @Patch('manage/:booking_id/cancel')
  @Roles(1, 2, 4)
  @UseGuards(ConfirmationGuard)
  @RequiresConfirmation()
  @ApiOperation({ summary: 'Cancel a booking. Requires "confirmed": true in the body.' })
  @ApiResponse({ status: 200, type: CancelBookingResponseDto })
  async cancelBooking(@Request() req: any, @Param('booking_id') bookingId: string, @Body() _body: ConfirmActionDto) {
    return this.bookingClient.send(
      { cmd: 'cancel_booking' },
      { token: req.user.access_token, bookingId }
    );
  }

  @Patch('manage/:booking_id/reschedule')
  @Roles(1, 2, 4)
  @ApiOperation({ summary: 'Reschedule a booking to a new date/time' })
  @ApiResponse({ status: 200, type: RescheduleBookingResponseDto })
  async rescheduleBooking(@Request() req: any, @Param('booking_id') bookingId: string, @Body() body: RescheduleBookingDto) {
    return this.bookingClient.send(
      { cmd: 'reschedule_booking' },
      { token: req.user.access_token, bookingId, ...body }
    );
  }
}