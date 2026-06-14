import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { BookingService } from './booking.service';

@Controller()
export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

  @MessagePattern({ cmd: 'submit_waiver' })
  async handleSubmitWaiver(
    @Payload() data: { 
      token: string; 
      ownerId: string; 
      bookingId: string; 
      petId: string; 
      waiverContent: string; 
      signatureData: string; 
    }
  ) {
    return this.bookingService.createDigitalWaiver(data);
  }
}