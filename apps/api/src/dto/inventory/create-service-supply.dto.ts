import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsString } from 'class-validator';

export class CreateServiceSupplyDto {
  @ApiProperty({
    example: 'grooming',
    description:
      'grooming | boarding | daycare | training | vet_consultations | essentials',
  })
  @IsString()
  @IsNotEmpty()
  service_type!: string;

  @ApiProperty({ example: 'c5c950d3-be77-4910-8188-397c8558e6a0' })
  @IsString()
  @IsNotEmpty()
  item_id!: string;

  @ApiProperty({
    example: 20,
    description:
      'How many bookings of this service type one unit of this item lasts.',
  })
  @IsNumber()
  uses_per_item!: number;
}
