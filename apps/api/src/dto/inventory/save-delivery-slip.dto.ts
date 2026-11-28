import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class SaveDeliverySlipDto {
  @ApiProperty({
    example: 25,
    description:
      'Total quantity received so far for this delivery — not an increment. Stock is adjusted by the delta against whatever was previously recorded, so revising this value up or down (e.g. Partial -> Received) corrects stock accordingly.',
  })
  @IsInt()
  @Min(0)
  quantity_received!: number;

  @ApiProperty({ example: 'Pawsitive Supply Co.' })
  @IsString()
  @IsNotEmpty()
  supplier!: string;

  @ApiProperty({
    example: 'Carlos Mendoza',
    description:
      "Display name — plain text, same as the receiving staff member's name shown in the FE form.",
  })
  @IsString()
  @IsNotEmpty()
  received_by!: string;

  @ApiProperty({ example: '2026-10-13' })
  @IsString()
  @IsNotEmpty()
  date_delivered!: string;

  @ApiProperty({
    example: 'Received',
    enum: ['Pending', 'Partial', 'Received'],
    description:
      "Saving as 'Received' auto-fulfills a matching open purchase request on the same item, if one exists.",
  })
  @IsIn(['Pending', 'Partial', 'Received'])
  status!: string;

  @ApiPropertyOptional({
    example: 'Two boxes damaged in transit, supplier notified.',
  })
  @IsOptional()
  @IsString()
  notes?: string;
}
