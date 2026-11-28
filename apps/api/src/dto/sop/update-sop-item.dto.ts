import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

const SOP_SHIFTS = ['Opening', 'During shift', 'Closing'] as const;

export class UpdateSopItemDto {
  @ApiPropertyOptional({ example: 'Opening', enum: SOP_SHIFTS })
  @IsOptional()
  @IsString()
  @IsIn(SOP_SHIFTS)
  shift?: string;

  @ApiPropertyOptional({ example: 'Count opening cash float and record it' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  text?: string;
}
