import { ApiProperty } from '@nestjs/swagger';

export class UpdateServiceSupplyDto {
  @ApiProperty({ example: 25, description: 'How many bookings of this service type one unit of this item lasts.' })
  uses_per_item!: number;
}
