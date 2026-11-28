import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class CheckoutDto {
  @ApiProperty({ example: 'pickup', description: 'pickup | delivery' })
  @IsString()
  @IsNotEmpty()
  delivery_method!: string;

  // Optional here on purpose — see confirm-action.dto.ts for why: the
  // CONFIRMATION_REQUIRED rejection must still come from ConfirmationGuard,
  // not from ValidationPipe rejecting a missing field first.
  @ApiProperty({
    example: true,
    description: 'Must be explicitly true — this action is rejected otherwise.',
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  confirmed?: boolean;

  // GAP FIX: checkout always operated on the caller's ENTIRE cart — no way
  // to check out a subset while leaving the rest for later (the FE's real
  // Cart page has a per-item "select to check out" feature). Optional and
  // backward-compatible: omitted entirely, behavior is unchanged (whole
  // cart). When present, only these cart lines are included in the order
  // and cleared — verified server-side to actually belong to the caller,
  // not trusted blindly.
  @ApiPropertyOptional({
    type: [String],
    description:
      'Specific cart_item_id values to check out. Omit to check out the entire cart (default, unchanged behavior).',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  cart_item_ids?: string[];
}
