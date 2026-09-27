import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class RescheduleBookingDto {
  @ApiProperty({ example: '2026-06-25' })
  @IsString()
  @IsNotEmpty()
  new_date!: string;

  @ApiProperty({ example: '10:30' })
  @IsString()
  @IsNotEmpty()
  new_time_slot!: string;
}
