import { ApiProperty } from '@nestjs/swagger';

export class SubmitBookingDto {
  @ApiProperty({ example: 'f037857e-0dd2-4306-842b-dce9f527c408' })
  pet_id!: string;

  @ApiProperty({ example: 'grooming', description: 'grooming | boarding | daycare | training | vet_consultations | essentials' })
  service_type!: string;

  @ApiProperty({ example: '2026-06-20' })
  booking_date!: string;

  @ApiProperty({ example: '09:00' })
  time_slot!: string;
}
