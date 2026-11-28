import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';

export class CreateAvailabilityBlockDto {
  @ApiProperty({
    example: '2026-12-25',
    description: 'ISO date (YYYY-MM-DD) to block.',
  })
  @IsISO8601()
  @IsNotEmpty()
  date!: string;

  @ApiPropertyOptional({
    example: 'boarding',
    enum: ['grooming', 'boarding', 'daycare', 'training', 'vet_consultations'],
    description: 'Omit for "all services".',
  })
  @IsOptional()
  @IsIn(['grooming', 'boarding', 'daycare', 'training', 'vet_consultations'])
  service?: string;

  @ApiPropertyOptional({
    example: '09:00',
    description:
      'One specific "HH:MM" slot to block. Omit to close the whole day instead.',
  })
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'time must be in 24-hour HH:MM format',
  })
  time?: string;

  @ApiPropertyOptional({
    example: 'Facility deep cleaning',
    description: 'Shown to clients on the calendar.',
  })
  @IsOptional()
  @IsString()
  reason?: string;
}
