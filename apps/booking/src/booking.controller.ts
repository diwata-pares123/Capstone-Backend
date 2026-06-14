import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { BookingService } from './booking.service';

@Controller()
export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

  // --- SPRINT 2 ---
  @MessagePattern({ cmd: 'submit_waiver' })
  async handleSubmitWaiver(
    @Payload() data: { token: string; ownerId: string; bookingId: string; petId: string; waiverContent: string; signatureData: string; }
  ) {
    return this.bookingService.createDigitalWaiver(data);
  }

  // --- SPRINT 3 ---
  @MessagePattern({ cmd: 'check_slot_availability' })
  async handleCheckAvailability(@Payload() data: { date: string; serviceType: string }) {
    // In a real scenario, this returns slots based on your business hours
    return { date: data.date, service_type: data.serviceType, available_slots: ["09:00", "10:30", "13:00", "14:30"] };
  }

  @MessagePattern({ cmd: 'submit_booking' })
  async handleSubmitBooking(@Payload() data: any) {
    return this.bookingService.createPendingBooking(data);
  }

  @MessagePattern({ cmd: 'get_booking_list' })
  async handleGetBookingList(@Payload() data: { token: string; date?: string }) {
    return this.bookingService.getBookingList(data.token, data.date);
  }

  @MessagePattern({ cmd: 'confirm_booking' })
  async handleConfirmBooking(@Payload() data: { token: string; bookingId: string }) {
    return this.bookingService.executeConfirmationWorkflow(data.token, data.bookingId);
  }

  @MessagePattern({ cmd: 'cancel_booking' })
  async handleCancelBooking(@Payload() data: { token: string; bookingId: string }) {
    return this.bookingService.updateBookingStatus(data.token, data.bookingId, 'Cancelled');
  }

  @MessagePattern({ cmd: 'reschedule_booking' })
  async handleRescheduleBooking(@Payload() data: any) {
    return this.bookingService.rescheduleBooking(data);
  }
}