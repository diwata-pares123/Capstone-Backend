import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class UsageReportDto {
  @ApiProperty({
    example: '08',
    description:
      "Two-digit month, matches the deduction_report view's booking_period grain.",
  })
  @IsString()
  @IsNotEmpty()
  month!: string;

  @ApiProperty({ example: '2026' })
  @IsString()
  @IsNotEmpty()
  year!: string;

  @ApiProperty({
    example: 'YOUR_SUPABASE_JWT_HERE',
    required: false,
    description:
      'Optional — falls back to the Authorization header token if omitted.',
  })
  @IsOptional()
  @IsString()
  token?: string;
}
