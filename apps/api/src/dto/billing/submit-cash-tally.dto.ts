import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class SubmitCashTallyDto {
  @ApiProperty({ example: '2026-10-24' })
  @IsISO8601()
  @IsNotEmpty()
  date!: string;

  @ApiProperty({ example: 2000 })
  @IsNumber()
  @Min(0)
  opening_float!: number;

  @ApiProperty({ example: 4735 })
  @IsNumber()
  @Min(0)
  counted_cash!: number;

  @ApiPropertyOptional({
    example: '₱50 short — possible change error on a shop sale.',
  })
  @IsOptional()
  @IsString()
  notes?: string;
}
