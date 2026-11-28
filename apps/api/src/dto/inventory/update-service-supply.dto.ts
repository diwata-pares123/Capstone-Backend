import { ApiProperty } from '@nestjs/swagger';
import { IsNumber } from 'class-validator';

export class UpdateServiceSupplyDto {
  @ApiProperty({
    example: 25,
    description:
      'How many bookings of this service type one unit of this item lasts.',
  })
  @IsNumber()
  uses_per_item!: number;
}
