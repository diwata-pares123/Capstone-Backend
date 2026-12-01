import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateOrderStatusDto {
  @ApiProperty({
    example: 'ready',
    description: 'pending | confirmed | ready | completed | cancelled',
  })
  @IsString()
  @IsNotEmpty()
  status!: string;

  // GAP FIX, 2026-12-01: manually-recordable delivery reference (e.g. a
  // courier name or tracking/reference number) -- distinct from
  // inventory.delivery_slips, which is supplier restocking, not customer
  // shop orders. Optional and independent of status: staff can attach or
  // update it on any fulfillment update, not just a specific status.
  @ApiPropertyOptional({
    example: 'Lalamove, rider Juan, ref #4821',
    description: 'Manually-recorded delivery reference/tracking note.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  delivery_notes?: string;
}
