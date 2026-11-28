import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

const SERVICE_KEYS = [
  'pawlor',
  'pawtel',
  'daycare',
  'pawcademy',
  'vet',
  'shop',
];

// Field names match Capstone-Frontend's hooks/usePromotions.js exactly
// (image, alt, heading, text, btnText, services, requiresAuth) — this is
// what the Manager Promotions page and the public Landing page already
// read today, not a redesigned shape.
export class PromotionDto {
  @ApiPropertyOptional({
    example: '/opening.jpg',
    description:
      'Image URL. Uploading the actual file is a separate concern (same as pet photos elsewhere in this API).',
  })
  @IsOptional()
  @IsString()
  image?: string;

  @ApiPropertyOptional({ example: 'Grand Opening Celebration' })
  @IsOptional()
  @IsString()
  alt?: string;

  @ApiProperty({ example: "PAW'S UP! IT'S OUR GRAND OPENING!" })
  @IsString()
  @IsNotEmpty()
  heading!: string;

  @ApiPropertyOptional({ example: 'Celebrate with us! Exclusive deals...' })
  @IsOptional()
  @IsString()
  text?: string;

  @ApiPropertyOptional({ example: 'See Services', default: 'Learn More' })
  @IsOptional()
  @IsString()
  btnText?: string;

  @ApiPropertyOptional({
    example: ['pawcademy'],
    type: [String],
    enum: SERVICE_KEYS,
    description: 'Empty array means "applies to all services".',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsIn(SERVICE_KEYS, { each: true })
  services?: string[];

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  requiresAuth?: boolean;
}
