import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional, IsString } from 'class-validator';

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

export class UpdateMarketingEntryDto {
  @ApiPropertyOptional({ example: '2026-12-25' })
  @IsOptional()
  @IsISO8601()
  date?: string;

  @ApiPropertyOptional({ example: 'Weekend daycare promo' })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional({ example: 'Facebook', enum: PLATFORMS })
  @IsOptional()
  @IsIn(PLATFORMS)
  platform?: string;

  @ApiPropertyOptional({ example: 'Promo', enum: TYPES })
  @IsOptional()
  @IsIn(TYPES)
  type?: string;

  @ApiPropertyOptional({ example: 'Scheduled', enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: string;

  @ApiPropertyOptional({ example: 'Waiting for promo approval.' })
  @IsOptional()
  @IsString()
  notes?: string;
}
