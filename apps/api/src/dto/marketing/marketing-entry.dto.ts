import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

const PLATFORMS = [
  'Facebook',
  'Instagram',
  'TikTok',
  'Website',
  'Email',
  'In-store',
];
const TYPES = [
  'Promo',
  'Event',
  'Educational',
  'Pet Feature',
  'Testimonial',
  'Announcement',
];
const STATUSES = ['Idea', 'Drafting', 'Scheduled', 'Posted'];

export class MarketingEntryDto {
  @ApiProperty({ example: '2026-12-25' })
  @IsISO8601()
  @IsNotEmpty()
  date!: string;

  @ApiProperty({ example: 'Weekend daycare promo' })
  @IsString()
  @IsNotEmpty()
  title!: string;

  @ApiProperty({ example: 'Facebook', enum: PLATFORMS })
  @IsIn(PLATFORMS)
  platform!: string;

  @ApiProperty({ example: 'Promo', enum: TYPES })
  @IsIn(TYPES)
  type!: string;

  @ApiPropertyOptional({
    example: 'Idea',
    enum: STATUSES,
    description: 'Defaults to "Idea".',
  })
  @IsOptional()
  @IsIn(STATUSES)
  status?: string;

  @ApiPropertyOptional({ example: 'Waiting for promo approval.' })
  @IsOptional()
  @IsString()
  notes?: string;
}
