import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  Inject,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import {
  RolesGuard,
  Roles,
  ConfirmationGuard,
  RequiresConfirmation,
} from '@app/common';
import { SubmitWaiverDto } from './dto/booking/submit-waiver.dto';
import { SubmitStyleReferenceDto } from './dto/booking/submit-style-reference.dto';
import { SubmitBookingDto } from './dto/booking/submit-booking.dto';
import { RescheduleBookingDto } from './dto/booking/reschedule-booking.dto';
import { RequestDiscountDto } from './dto/booking/request-discount.dto';
import { ReviewDiscountDto } from './dto/booking/review-discount.dto';
import { ReviewWaiverDto } from './dto/booking/review-waiver.dto';
import { CreateAvailabilityBlockDto } from './dto/booking/create-availability-block.dto';
import { ReassignStaffDto } from './dto/booking/reassign-staff.dto';
import { ConfirmActionDto } from './dto/shared/confirm-action.dto';
import {
  SubmitWaiverResponseDto,
  SubmitStyleReferenceResponseDto,
  ListWaiversResponseDto,
  ReviewWaiverResponseDto,
  CheckKennelAvailabilityResponseDto,
  CheckSlotAvailabilityResponseDto,
  CreateAvailabilityBlockResponseDto,
  RemoveAvailabilityBlockResponseDto,
  ListAvailabilityBlocksResponseDto,
  ReassignStaffResponseDto,
  SubmitBookingResponseDto,
  GetBookingListResponseDto,
  GetMyBookingsResponseDto,
  ConfirmBookingResponseDto,
  CancelBookingResponseDto,
  RescheduleBookingResponseDto,
  RequestDiscountResponseDto,
  ReviewDiscountResponseDto,
} from './dto/booking/booking-responses.dto';

@ApiTags('Booking')
@ApiBearerAuth()
@Controller('booking')
@UseGuards(RolesGuard)
export class BookingGatewayController {
  constructor(
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
    @Inject('QR_SERVICE') private readonly qrClient: ClientProxy,
  ) {}

  // Fire-and-forget: a notification failure should never fail the real
  // action it's attached to. Same orchestration shape as payments.
  // controller.ts's cross-service calls — the gateway, not a
  // microservice, makes this second TCP call.
  private notify(audience: string, title: string, body: string, link?: string) {
    this.qrClient
      .send({ cmd: 'create_notification' }, { audience, title, body, link })
      .subscribe({ error: () => {} });
  }

  // =====================================
  // SPRINT 2: EXISTING ENDPOINTS
  // =====================================
  @Post('waiver')
  @Roles(1, 2, 4)
  @ApiOperation({ summary: 'File a digital waiver for a booking' })
  @ApiResponse({ status: 201, type: SubmitWaiverResponseDto })
  submitWaiver(@Request() req: any, @Body() body: SubmitWaiverDto) {
    const {
      booking_id: bookingId,
      pet_id: petId,
      waiver_content: waiverContent,
      signature_data: signatureData,
      scan_base64: scanBase64,
      mime_type: mimeType,
    } = body;
    return this.bookingClient.send(
      { cmd: 'submit_waiver' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        bookingId,
        petId,
        waiverContent,
        signatureData,
        scanBase64,
        mimeType,
      },
    );
  }

  // GAP FIX: ServiceBookingPage.jsx's style-reference photo/notes used to
  // save to local-only storage (groomingStore.js) and never reach the
  // groomer — this is the real backend call behind it, same
  // backend-mediated upload pattern as submitWaiver above. Pet-Owner-only,
  // same as the page that calls it.
  @Post('style-reference')
  @Roles(4)
  @ApiOperation({ summary: 'Attach a grooming style reference (photo/notes) to a booking' })
  @ApiResponse({ status: 201, type: SubmitStyleReferenceResponseDto })
  async submitStyleReference(@Request() req: any, @Body() body: SubmitStyleReferenceDto) {
    const {
      booking_id: bookingId,
      pet_id: petId,
      notes,
      image_base64: imageBase64,
      mime_type: mimeType,
    } = body;
    const result: any = await firstValueFrom(
      this.bookingClient.send(
        { cmd: 'submit_style_reference' },
        {
          ownerId: req.user.user_id,
          bookingId,
          petId,
          notes,
          imageBase64,
          mimeType,
        },
      ),
    );
    // GAP FIX: this never reached the groomer at all before -- "new
    // booking"/"new assignment" already notify('frontdesk'/audience, ...)
    // the same way right after their own firstValueFrom above; this is the
    // same mechanism for the third of the three notification types.
    this.notify(
      'pet_groomer',
      'Style reference uploaded',
      `A style reference was added for booking ${bookingId}.`,
      'Schedule',
    );
    return result;
  }

  // GAP FIX: WaiversPage.jsx's review queue — staff-only, Pet Owner never
  // sees other owners' waivers. Defaults to pending_review via ?status=,
  // same as payments' queue endpoint.
  @Get('waivers')
  @Roles(1, 2, 5)
  @ApiOperation({
    summary:
      'List waivers for review, filterable by status (defaults to all if omitted)',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    description: 'pending_review | verified | rejected',
  })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  @ApiResponse({ status: 200, type: ListWaiversResponseDto })
  listWaivers(
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.bookingClient.send(
      { cmd: 'list_waivers' },
      { status, page, pageSize },
    );
  }

  @Patch('waiver/:waiver_id/review')
  @Roles(1, 2, 5)
  @UseGuards(ConfirmationGuard)
  @RequiresConfirmation()
  @ApiOperation({
    summary:
      'Verify or reject a pending waiver. Requires "confirmed": true in the body; reject_reason required when rejecting.',
  })
  @ApiResponse({ status: 200, type: ReviewWaiverResponseDto })
  async reviewWaiver(
    @Request() req: any,
    @Param('waiver_id') waiverId: string,
    @Body() body: ReviewWaiverDto,
  ) {
    const result: any = await firstValueFrom(
      this.bookingClient.send(
        { cmd: 'review_waiver' },
        {
          waiverId,
          reviewedBy: req.user.user_id,
          decision: body.decision,
          rejectReason: body.reject_reason,
        },
      ),
    );
    if (result?.data?.owner_id) {
      const rejectReasonNote = body.reject_reason
        ? ` (${body.reject_reason})`
        : '';
      const body2 =
        body.decision === 'verified'
          ? 'Your waiver has been verified.'
          : `Your waiver was not accepted${rejectReasonNote} — no action needed, you'll sign it in person at check-in instead.`;
      this.notify(
        `owner:${result.data.owner_id}`,
        body.decision === 'verified'
          ? 'Waiver verified'
          : 'Waiver — manual signing at check-in',
        body2,
        'bookings',
      );
    }
    return result;
  }

  @Get('kennels/availability')
  @Roles(1, 2)
  @ApiOperation({
    summary: 'Check current kennel occupancy/availability counts',
  })
  @ApiResponse({ status: 200, type: CheckKennelAvailabilityResponseDto })
  checkAvailability(@Request() req: any) {
    return this.bookingClient.send(
      { cmd: 'check_kennel_availability' },
      { token: req.user.access_token },
    );
  }

  // =====================================
  // SPRINT 3: SCHEDULING & MANAGEMENT
  // =====================================
  @Get('availability')
  @Roles(1, 2, 4)
  @ApiOperation({
    summary: 'Check available time slots for a given date and service type',
  })
  @ApiQuery({ name: 'date', example: '2026-06-20' })
  @ApiQuery({ name: 'service_type', example: 'grooming' })
  @ApiResponse({ status: 200, type: CheckSlotAvailabilityResponseDto })
  checkSlotAvailability(
    @Request() req: any,
    @Query('date') date: string,
    @Query('service_type') serviceType: string,
  ) {
    return this.bookingClient.send(
      { cmd: 'check_slot_availability' },
      { token: req.user.access_token, date, serviceType },
    );
  }

  // GAP FIX: blocking lived entirely in the FE's local-only
  // availabilityStore — never synced, so a different customer/device could
  // still book a "closed" slot. Front Desk/Manager only, matching
  // BookingAvailabilityPage.jsx's own stated audience exactly.
  @Post('availability/block')
  @Roles(2, 5)
  @ApiOperation({
    summary:
      'Close a whole day (optionally for one service), or block one specific time slot. Never touches a booking already confirmed in it.',
  })
  @ApiResponse({ status: 201, type: CreateAvailabilityBlockResponseDto })
  createAvailabilityBlock(
    @Request() req: any,
    @Body() body: CreateAvailabilityBlockDto,
  ) {
    return this.bookingClient.send(
      { cmd: 'create_availability_block' },
      {
        createdBy: req.user.user_id,
        date: body.date,
        service: body.service,
        time: body.time,
        reason: body.reason,
      },
    );
  }

  @Get('availability/blocks')
  @Roles(2, 5)
  @ApiOperation({
    summary: 'Staff-only: list every current/future availability block',
  })
  @ApiResponse({ status: 200, type: ListAvailabilityBlocksResponseDto })
  listAvailabilityBlocks() {
    return this.bookingClient.send({ cmd: 'list_availability_blocks' }, {});
  }

  @Delete('availability/block/:block_id')
  @Roles(2, 5)
  @ApiOperation({ summary: 'Reopen a day or time slot by removing its block' })
  @ApiResponse({ status: 200, type: RemoveAvailabilityBlockResponseDto })
  removeAvailabilityBlock(@Param('block_id') blockId: string) {
    return this.bookingClient.send(
      { cmd: 'remove_availability_block' },
      { blockId },
    );
  }

  @Post('submit')
  @Roles(1, 2, 4)
  @ApiOperation({
    summary:
      'Submit a new booking request. total_price is computed server-side from size/type_option/hourly_duration/training_type/add_on_keys — see GET /booking/pricing-catalog for valid values.',
  })
  @ApiResponse({ status: 201, type: SubmitBookingResponseDto })
  async submitBooking(@Request() req: any, @Body() body: SubmitBookingDto) {
    const result: any = await firstValueFrom(
      this.bookingClient.send(
        { cmd: 'submit_booking' },
        { token: req.user.access_token, ownerId: req.user.user_id, ...body },
      ),
    );
    this.notify(
      'frontdesk',
      'New booking request',
      `A new booking request (${result.booking_id}) is waiting for confirmation.`,
      'Client Bookings',
    );
    return result;
  }

  @Get('manage/list')
  @Roles(1, 2, 3, 5) // Business Owner, Front Desk, Manager see everything; Attendant/Groomer (3) sees only bookings assigned to them — enforced by RLS (db/09_attendant_own_bookings_read.sql), not filtered here, same pattern as Manager's own scoped policy (db/07_manager_booking_read.sql)
  @ApiOperation({
    summary:
      'Fetch the front-desk calendar/list of bookings (staff only, paginated, page 1/20 by default). Business Owner/Front Desk/Manager see all bookings; Attendant/Groomer see only bookings assigned to them.',
  })
  @ApiQuery({ name: 'date', required: false, example: '2026-06-20' })
  // GAP FIX, 2026-12-01: Client Bookings used to always fetch the entire
  // table (7,700+ rows, 52 pages at page_size 150) regardless of its own
  // date filter, which only ever applied client-side AFTER the full fetch
  // -- confirmed live as the real cause of its ~81s load. from_date/to_date
  // let a caller ask for just the range it actually needs (inclusive on
  // both ends); independent of `date` above (exact match, used elsewhere),
  // and both optional/additive -- no params still means unfiltered, so
  // every existing caller is unaffected.
  @ApiQuery({ name: 'from_date', required: false, example: '2026-06-20' })
  @ApiQuery({ name: 'to_date', required: false, example: '2026-06-27' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetBookingListResponseDto })
  getBookingList(
    @Request() req: any,
    @Query('date') date?: string,
    @Query('from_date') fromDate?: string,
    @Query('to_date') toDate?: string,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.bookingClient.send(
      { cmd: 'get_booking_list' },
      { token: req.user.access_token, date, fromDate, toDate, page, pageSize },
    );
  }

  // GAP FIX: Pet Owner's own bookings (manage/list above is staff-only)
  @Get('my-bookings')
  @Roles(1, 2, 4)
  @ApiOperation({
    summary:
      "Fetch the logged-in Pet Owner's own bookings (paginated, page 1/20 by default)",
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetMyBookingsResponseDto })
  getMyBookings(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.bookingClient.send(
      { cmd: 'get_my_bookings' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        page,
        pageSize,
      },
    );
  }

  @Patch('manage/:booking_id/confirm')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      'Confirm a pending booking (generates ITIL service request + email)',
  })
  @ApiResponse({ status: 200, type: ConfirmBookingResponseDto })
  async confirmBooking(
    @Request() req: any,
    @Param('booking_id') bookingId: string,
  ) {
    const result: any = await firstValueFrom(
      this.bookingClient.send(
        { cmd: 'confirm_booking' },
        { token: req.user.access_token, bookingId },
      ),
    );
    if (result?.owner_id) {
      this.notify(
        `owner:${result.owner_id}`,
        'Booking confirmed',
        `Your booking ${result.booking_id} is confirmed. See you soon!`,
        'bookings',
      );
    }
    return result;
  }

  // GAP FIX: Front Desk's Staff Assignments tab was writing to a
  // local-only store, never reconciled with the real auto-balanced
  // assigned_staff_id. Originally scoped Front Desk-only on the belief
  // that "assignments are Front Desk's job" matched the FE's design --
  // confirmed wrong (found by the AI-layer dev auditing this against
  // real FE usage): ManagerView.jsx:761-769 already wires Manager into
  // this exact action ("Manager assigns staff too (role matrix: Task
  // Assignation)"), live-confirmed to 403 for a real Manager token
  // before this fix. Widened to match the FE's actual, deliberate
  // design -- Business Owner (role 1) stays excluded, unchanged.
  @Patch('manage/:booking_id/assign-staff')
  @Roles(2, 5)
  @ApiOperation({
    summary:
      'Manually assign/reassign/unassign the Attendant or Groomer handling this booking, overriding the auto-balanced pick. Locked once the booking is completed.',
  })
  @ApiResponse({ status: 200, type: ReassignStaffResponseDto })
  async reassignStaff(
    @Param('booking_id') bookingId: string,
    @Body() body: ReassignStaffDto,
  ) {
    const result: any = await firstValueFrom(
      this.bookingClient.send(
        { cmd: 'reassign_staff' },
        { bookingId, staffId: body.staff_id },
      ),
    );
    if (body.staff_id) {
      const audience =
        result?.assigned_specialization === 'groomer'
          ? 'pet_groomer'
          : 'pet_attendant';
      this.notify(
        audience,
        'New assignment',
        `You were assigned to booking ${bookingId}.`,
        'Schedule',
      );
    }
    return result;
  }

  @Patch('manage/:booking_id/cancel')
  @Roles(1, 2, 4)
  @UseGuards(ConfirmationGuard)
  @RequiresConfirmation()
  @ApiOperation({
    summary: 'Cancel a booking. Requires "confirmed": true in the body.',
  })
  @ApiResponse({ status: 200, type: CancelBookingResponseDto })
  cancelBooking(
    @Request() req: any,
    @Param('booking_id') bookingId: string,
    @Body() _body: ConfirmActionDto,
  ) {
    return this.bookingClient.send(
      { cmd: 'cancel_booking' },
      { token: req.user.access_token, bookingId },
    );
  }

  @Patch('manage/:booking_id/reschedule')
  @Roles(1, 2, 4)
  @ApiOperation({ summary: 'Reschedule a booking to a new date/time' })
  @ApiResponse({ status: 200, type: RescheduleBookingResponseDto })
  rescheduleBooking(
    @Request() req: any,
    @Param('booking_id') bookingId: string,
    @Body() body: RescheduleBookingDto,
  ) {
    return this.bookingClient.send(
      { cmd: 'reschedule_booking' },
      { token: req.user.access_token, bookingId, ...body },
    );
  }

  // GAP FIX: Front Desk's "Request Discount" modal (FrontdeskBookingsPage.jsx)
  // was writing straight to a local-only store — approving a discount there
  // never touched anything real. Front Desk only, matches the FE: it's their
  // judgment call, not a customer-facing coupon. The booking's real
  // total_price is resolved server-side; the FE's own "Booking Total" input
  // is never trusted (same pattern as payment-proof amounts earlier).
  @Patch('manage/:booking_id/discount/request')
  @Roles(2)
  @ApiOperation({
    summary:
      'Front Desk: request a discretionary discount on a pending/confirmed booking, for Business Owner approval',
  })
  @ApiResponse({ status: 200, type: RequestDiscountResponseDto })
  async requestDiscount(
    @Request() req: any,
    @Param('booking_id') bookingId: string,
    @Body() body: RequestDiscountDto,
  ) {
    const result: any = await firstValueFrom(
      this.bookingClient.send(
        { cmd: 'request_discount' },
        {
          token: req.user.access_token,
          bookingId,
          requestedBy: req.user.user_id,
          ...body,
        },
      ),
    );
    this.notify(
      'bussowner',
      'Discount requested',
      `Booking ${bookingId}'s discount request (${body.percent}%) needs your review.`,
      'Approvals',
    );
    return result;
  }

  // Business Owner only — Manager can see discount_status on the booking
  // record but, per the FE's own design, never acts on it. Same re-review
  // 409 guard as payments' approve/reject (billing-service.service.ts).
  @Patch('manage/:booking_id/discount/review')
  @Roles(1)
  @UseGuards(ConfirmationGuard)
  @RequiresConfirmation()
  @ApiOperation({
    summary:
      'Business Owner: approve or reject a pending discount request. Requires "confirmed": true in the body.',
  })
  @ApiResponse({ status: 200, type: ReviewDiscountResponseDto })
  async reviewDiscount(
    @Request() req: any,
    @Param('booking_id') bookingId: string,
    @Body() body: ReviewDiscountDto,
  ) {
    const result: any = await firstValueFrom(
      this.bookingClient.send(
        { cmd: 'review_discount' },
        {
          token: req.user.access_token,
          bookingId,
          reviewedBy: req.user.user_id,
          decision: body.decision,
          note: body.note,
        },
      ),
    );
    this.notify(
      'frontdesk',
      body.decision === 'approved' ? 'Discount approved' : 'Discount rejected',
      `Booking ${bookingId}'s discount request was ${body.decision}.`,
      'Client Bookings',
    );
    return result;
  }
}

// Genuinely public, same mechanism as ShopGatewayController's GET
// /shop/products -- no @UseGuards anywhere on this class or its one
// method, not a token-required-but-role-open route like the rest of
// BookingGatewayController above. Moved out of that class specifically
// so it doesn't inherit its class-level @UseGuards(RolesGuard); same
// 'booking' path prefix and same /pricing-catalog route, so no existing
// caller's URL changes. Confirmed live: the 4 public marketing pages
// (Pawlor/Pawtel/Pawcademy/Vet Consultations) already show this same
// pricing data to fully anonymous visitors with zero account -- gating
// the API while the FE already shows the numbers unauthenticated
// protected nothing real.
@ApiTags('Booking')
@Controller('booking')
export class BookingPublicGatewayController {
  constructor(
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
  ) {}

  @Get('pricing-catalog')
  @ApiOperation({
    summary:
      'Get the real pricing catalog (sizes, type options, training types, add-ons) used to compute total_price server-side. Public -- no auth required.',
  })
  getPricingCatalog() {
    return this.bookingClient.send({ cmd: 'get_pricing_catalog' }, {});
  }
}
