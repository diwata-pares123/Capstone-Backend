import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { BookingService } from './booking.service';

@Controller()
export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

  @MessagePattern({ cmd: 'check_booking_for_proof_upload' })
  async handleCheckBookingForProofUpload(
    @Payload() data: { bookingId: string },
  ) {
    await this.bookingService.checkBookingForProofUpload(data);
    return { success: true };
  }

  // --- SPRINT 2 ---
  @MessagePattern({ cmd: 'submit_waiver' })
  async handleSubmitWaiver(
    @Payload()
    data: {
      token: string;
      ownerId: string;
      bookingId: string;
      petId: string;
      waiverContent: string;
      signatureData?: string;
      scanBase64: string;
      mimeType?: string;
    },
  ) {
    return this.bookingService.createDigitalWaiver(data);
  }

  @MessagePattern({ cmd: 'submit_style_reference' })
  async handleSubmitStyleReference(
    @Payload()
    data: {
      ownerId: string;
      bookingId: string;
      petId: string;
      notes?: string;
      imageBase64?: string;
      mimeType?: string;
    },
  ) {
    return this.bookingService.submitStyleReference(data);
  }

  @MessagePattern({ cmd: 'list_waivers' })
  async handleListWaivers(
    @Payload()
    data: {
      status?: string;
      page?: string | number;
      pageSize?: string | number;
    },
  ) {
    return this.bookingService.listWaivers(data);
  }

  @MessagePattern({ cmd: 'review_waiver' })
  async handleReviewWaiver(
    @Payload()
    data: {
      waiverId: string;
      reviewedBy: string;
      decision: 'verified' | 'rejected';
      rejectReason?: string;
    },
  ) {
    return this.bookingService.reviewWaiver(data);
  }

  // --- SPRINT 3 ---

  // ✅ FIXED: No longer using mocked fake data. Now calls the actual database check!
  @MessagePattern({ cmd: 'check_slot_availability' })
  async handleCheckAvailability(
    @Payload() data: { token: string; date: string; serviceType: string },
  ) {
    return this.bookingService.checkSlotAvailability(data);
  }

  @MessagePattern({ cmd: 'create_availability_block' })
  async handleCreateAvailabilityBlock(
    @Payload()
    data: {
      createdBy: string;
      date: string;
      service?: string;
      time?: string;
      reason?: string;
    },
  ) {
    return this.bookingService.createAvailabilityBlock(data);
  }

  @MessagePattern({ cmd: 'remove_availability_block' })
  async handleRemoveAvailabilityBlock(@Payload() data: { blockId: string }) {
    return this.bookingService.removeAvailabilityBlock(data);
  }

  @MessagePattern({ cmd: 'list_availability_blocks' })
  async handleListAvailabilityBlocks() {
    return this.bookingService.listAvailabilityBlocks();
  }

  @MessagePattern({ cmd: 'check_kennel_availability' })
  async handleCheckKennelAvailability(@Payload() data: { token: string }) {
    return this.bookingService.checkKennelAvailability(data);
  }

  @MessagePattern({ cmd: 'submit_booking' })
  async handleSubmitBooking(@Payload() data: any) {
    return this.bookingService.createPendingBooking(data);
  }

  @MessagePattern({ cmd: 'get_pricing_catalog' })
  async handleGetPricingCatalog() {
    return this.bookingService.getPricingCatalog();
  }

  @MessagePattern({ cmd: 'get_booking_list' })
  async handleGetBookingList(
    @Payload()
    data: {
      token: string;
      date?: string;
      fromDate?: string;
      toDate?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.bookingService.getBookingList(
      data.token,
      data.date,
      data.page,
      data.pageSize,
      data.fromDate,
      data.toDate,
    );
  }

  @MessagePattern({ cmd: 'get_reports_bookings_summary' })
  async handleGetReportsBookingsSummary(
    @Payload()
    data: { token: string; from: string; to: string; period: string },
  ) {
    return this.bookingService.getReportsBookingsSummary(data);
  }

  @MessagePattern({ cmd: 'get_my_bookings' })
  async handleGetMyBookings(
    @Payload()
    data: {
      token: string;
      ownerId: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.bookingService.getMyBookings(data);
  }

  @MessagePattern({ cmd: 'get_booking_detail' })
  async handleGetBookingDetail(
    @Payload() data: { token: string; bookingId: string },
  ) {
    return this.bookingService.getBookingDetail(data);
  }

  @MessagePattern({ cmd: 'get_booking_fields_for_routine' })
  async handleGetBookingFieldsForRoutine(
    @Payload() data: { token: string; bookingIds: string[] },
  ) {
    return this.bookingService.getBookingFieldsForRoutine(data);
  }

  @MessagePattern({ cmd: 'get_booking_service_type' })
  async handleGetBookingServiceType(@Payload() data: { bookingId: string }) {
    return this.bookingService.getBookingServiceType(data);
  }

  @MessagePattern({ cmd: 'confirm_booking' })
  async handleConfirmBooking(
    @Payload() data: { token: string; bookingId: string },
  ) {
    return this.bookingService.executeConfirmationWorkflow(
      data.token,
      data.bookingId,
    );
  }

  @MessagePattern({ cmd: 'cancel_booking' })
  async handleCancelBooking(
    @Payload() data: { token: string; bookingId: string },
  ) {
    return this.bookingService.updateBookingStatus(
      data.token,
      data.bookingId,
      'Cancelled',
    );
  }

  @MessagePattern({ cmd: 'reassign_staff' })
  async handleReassignStaff(
    @Payload() data: { bookingId: string; staffId?: string | null },
  ) {
    return this.bookingService.reassignStaff(data);
  }

  @MessagePattern({ cmd: 'reschedule_booking' })
  async handleRescheduleBooking(@Payload() data: any) {
    return this.bookingService.rescheduleBooking(data);
  }

  @MessagePattern({ cmd: 'set_booking_payment_status' })
  async handleSetBookingPaymentStatus(
    @Payload() data: { bookingId: string; paymentStatus: string },
  ) {
    return this.bookingService.setBookingPaymentStatus(data);
  }

  @MessagePattern({ cmd: 'request_discount' })
  async handleRequestDiscount(@Payload() data: any) {
    return this.bookingService.requestDiscount(data);
  }

  @MessagePattern({ cmd: 'review_discount' })
  async handleReviewDiscount(@Payload() data: any) {
    return this.bookingService.reviewDiscount(data);
  }
}
