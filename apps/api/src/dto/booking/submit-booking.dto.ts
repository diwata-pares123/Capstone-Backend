import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class SubmitBookingDto {
  @ApiProperty({ example: 'f037857e-0dd2-4306-842b-dce9f527c408' })
  @IsString()
  @IsNotEmpty()
  pet_id!: string;

  @ApiProperty({ example: 'grooming', description: 'grooming | boarding | daycare | training | vet_consultations | essentials' })
  @IsString()
  @IsNotEmpty()
  service_type!: string;

  @ApiProperty({ example: '2026-06-20' })
  @IsString()
  @IsNotEmpty()
  booking_date!: string;

  @ApiProperty({ example: '09:00' })
  @IsString()
  @IsNotEmpty()
  time_slot!: string;
}
