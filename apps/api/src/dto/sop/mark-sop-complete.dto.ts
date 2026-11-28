import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class MarkSopCompleteDto {
  @ApiProperty({
    example: 'fd-1',
    description: "The FE's fixed checklist item id.",
  })
  @IsString()
  @IsNotEmpty()
  item_id!: string;

  @ApiPropertyOptional({
    example: '2026-10-24',
    description: 'Defaults to today.',
  })
  @IsOptional()
  @IsISO8601()
  date?: string;
}
