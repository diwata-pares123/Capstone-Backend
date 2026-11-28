import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MaxLength,
} from 'class-validator';

export class UploadPaymentProofDto {
  @ApiProperty({
    example: 'booking',
    description: '"booking" or "order" — which record this proof is for.',
  })
  @IsString()
  @IsIn(['booking', 'order'])
  reference_type!: 'booking' | 'order';

  @ApiProperty({ example: 'booking-or-order-uuid' })
  @IsString()
  @IsNotEmpty()
  reference_id!: string;

  // GAP FIX: lets Front Desk cross-check the typed number against the
  // uploaded screenshot before approving — a second verification
  // signal, not a replacement for the screenshot or the claimed
  // amount. Deliberately no format/length-pattern validation beyond a
  // sane max: this covers both GCash and bank transfers, and bank
  // reference formats vary too much across providers to validate
  // safely against a single pattern.
  @ApiProperty({
    example: '1234567890123',
    description:
      'The GCash/bank transaction reference number from the receipt.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  reference_number!: string;

  // GAP FIX: bookings now persist a real amount_due_now (a fixed
  // reservation fee, set server-side at submission time) — this field
  // is fully ignored for BOTH reference types now (orders were always
  // server-resolved from inventory.orders.total; bookings used to be
  // self-reported here, no longer). Left optional/accepted rather than
  // removed so an older client still sending it doesn't break — the
  // global ValidationPipe just drops it silently either way.
  @ApiPropertyOptional({
    deprecated: true,
    example: 850.0,
    description:
      'Ignored — the real amount is always resolved server-side for both bookings and orders now.',
  })
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  amount?: number;

  @ApiProperty({
    description: 'Base64-encoded screenshot (data URI prefix optional).',
  })
  @IsString()
  @IsNotEmpty()
  image_base64!: string;

  @ApiPropertyOptional({ example: 'image/jpeg' })
  @IsOptional()
  @IsString()
  mime_type?: string;
}
