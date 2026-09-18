import { ApiProperty } from '@nestjs/swagger';

export class RescheduleBookingDto {
  @ApiProperty({ example: '2026-06-25' })
  new_date!: string;

  @ApiProperty({ example: '10:30' })
  new_time_slot!: string;
}
