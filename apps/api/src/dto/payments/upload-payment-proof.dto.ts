import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class UploadPaymentProofDto {
  @ApiProperty({ example: 'booking', description: '"booking" or "order" — which record this proof is for.' })
  @IsString()
  @IsIn(['booking', 'order'])
  reference_type!: 'booking' | 'order';

  @ApiProperty({ example: 'booking-or-order-uuid' })
  @IsString()
  @IsNotEmpty()
  reference_id!: string;

  // Required only for a booking (no price list exists on a booking
  // itself) — ignored for an order, whose amount is always resolved
  // server-side from inventory.orders.total. Validated as a business
  // rule in the service, not here, since "required" depends on
  // reference_type.
  @ApiPropertyOptional({ example: 850.0, description: 'Required for reference_type "booking" — the amount the Pet Owner is claiming to have paid. Ignored for "order" (resolved server-side from the real order total).' })
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  amount?: number;

  @ApiProperty({ description: 'Base64-encoded screenshot (data URI prefix optional).' })
  @IsString()
  @IsNotEmpty()
  image_base64!: string;

  @ApiPropertyOptional({ example: 'image/jpeg' })
  @IsOptional()
  @IsString()
  mime_type?: string;
}
