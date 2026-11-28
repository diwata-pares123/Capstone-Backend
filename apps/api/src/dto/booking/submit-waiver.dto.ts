import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class SubmitWaiverDto {
  @ApiProperty({ example: 'e7916dac-e5cc-4bf0-8f5e-aae3a30fbdaa' })
  @IsString()
  @IsNotEmpty()
  booking_id!: string;

  @ApiProperty({ example: '88888888-8888-8888-8888-888888888888' })
  @IsString()
  @IsNotEmpty()
  pet_id!: string;

  @ApiProperty({
    example:
      'I agree to the terms and conditions of the pet care facility safety policies.',
  })
  @IsString()
  @IsNotEmpty()
  waiver_content!: string;

  // GAP FIX: the real flow is print-sign-scan-upload, not a canvas
  // e-signature — this was never a true e-signature either (just an
  // encrypted text blob), so nothing real is lost making it optional.
  // Kept for backward compatibility only; scan_base64 below is what the
  // real flow actually sends now.
  @ApiPropertyOptional({ example: 'Signed physically, see uploaded scan.' })
  @IsOptional()
  @IsString()
  signature_data?: string;

  @ApiProperty({
    example: 'data:image/jpeg;base64,/9j/4AAQSkZJRg...',
    description:
      'The scanned/photographed signed waiver — required. Uploaded to a private Storage bucket server-side, same pattern as payment-proof screenshots.',
  })
  @IsString()
  @IsNotEmpty()
  scan_base64!: string;

  @ApiPropertyOptional({ example: 'image/jpeg' })
  @IsOptional()
  @IsString()
  mime_type?: string;
}
