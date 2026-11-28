import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

// GAP FIX: total_price used to be required here, trusted straight from
// the client's own pricing config — any caller without that exact
// frontend (confirmed live: the Capstone-AI Agent Layer has no frontend
// and, correctly, refuses to invent a shadow price list) had no way to
// submit a priced booking at all. The backend now computes the real
// total itself from these selections (booking-pricing.ts, a verified
// 1:1 port of the frontend's own pricing config) — total_price is no
// longer accepted here at all; a client-sent value is silently ignored.
export class SubmitBookingDto {
  @ApiProperty({ example: 'f037857e-0dd2-4306-842b-dce9f527c408' })
  @IsString()
  @IsNotEmpty()
  pet_id!: string;

  @ApiProperty({
    example: 'grooming',
    description:
      'grooming | boarding | daycare | training | vet_consultations | essentials',
  })
  @IsString()
  @IsNotEmpty()
  service_type!: string;

  @ApiProperty({ example: '2026-06-20' })
  @IsString()
  @IsNotEmpty()
  booking_date!: string;

  @ApiProperty({ example: '09:00' })
  @IsString()
  @IsNotEmpty()
  time_slot!: string;

  @ApiPropertyOptional({
    example: 'Dog Medium (7.01kg - 12kg)',
    description:
      'Required for grooming/boarding. One of: "Dog Small (7kg & Below)", "Dog Medium (7.01kg - 12kg)", "Dog Large (12.01 kg - 19kg)", "Dog XL (19.01kg- 25kg)", "Dog Giant (25.01kg - up)", "Cat".',
  })
  @IsOptional()
  @IsString()
  size?: string;

  @ApiPropertyOptional({
    example: 'Full Grooming',
    description:
      'Required for grooming ("Bath & Blow-Dry / Full Shave Only" | "Full Grooming") or boarding ("Hourly" | "Weekday" | "Weekend").',
  })
  @IsOptional()
  @IsString()
  type_option?: string;

  @ApiPropertyOptional({
    example: 3,
    description:
      'Boarding + type_option "Hourly" only — number of hours, defaults to 1 if omitted.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  hourly_duration?: number;

  @ApiPropertyOptional({
    example: 'advanced',
    description: 'Required for training. One of: basic | advanced | bundle.',
  })
  @IsOptional()
  @IsIn(['basic', 'advanced', 'bundle'])
  training_type?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['nail_trim_file', 'ear_cleaning'],
    description:
      'Selected add-on/service keys. Required (at least one) for vet_consultations. See GET /booking/pricing-catalog for the full key list per service_type.',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  add_on_keys?: string[];

  // GAP FIX: 'essentials' has no pricing catalog at all (confirmed live —
  // zero real accounts have ever used it, never part of the frontend's
  // pricing config) — it's a manually-priced/miscellaneous booking type,
  // not one of the 5 catalog-priced types this migration covers. Ignored
  // for every other service_type.
  @ApiPropertyOptional({
    example: 500,
    description:
      "Only used for service_type 'essentials', which has no fixed pricing catalog. Ignored for every other service_type.",
  })
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  total_price?: number;
}
