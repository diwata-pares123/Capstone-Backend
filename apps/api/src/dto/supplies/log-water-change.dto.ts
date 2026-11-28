import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  NotEquals,
} from 'class-validator';

export class LogWaterChangeDto {
  @ApiProperty({
    example: -5,
    description:
      'Positive = delivery/refill, negative = usage. Clamped server-side to [0, capacity_gallons].',
  })
  @IsNumber()
  @NotEquals(0)
  change!: number;

  @ApiProperty({ example: 'Pawtel suites', required: false })
  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateGuestItemDto {
  @ApiProperty({ example: 'Blue Chew Toy' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiPropertyOptional({ example: 'toy' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({
    example: 10,
    description: 'Starting count, all in "available".',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  available?: number;
}

export class MoveGuestItemDto {
  @ApiProperty({
    example: 'available',
    enum: ['available', 'in_use', 'to_clean', 'damaged'],
  })
  @IsString()
  @IsNotEmpty()
  from!: string;

  @ApiProperty({
    example: 'in_use',
    enum: ['available', 'in_use', 'to_clean', 'damaged'],
  })
  @IsString()
  @IsNotEmpty()
  to!: string;

  @ApiPropertyOptional({ example: 1, description: 'Defaults to 1.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;
}
