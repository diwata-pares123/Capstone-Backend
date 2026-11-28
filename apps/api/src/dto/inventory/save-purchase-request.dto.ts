import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';

export class SavePurchaseRequestDto {
  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(1)
  quantity_requested!: number;

  @ApiProperty({
    example: 'Carlos Mendoza',
    description:
      "Display name — plain text, same as the requesting staff member's name shown in the FE form.",
  })
  @IsString()
  @IsNotEmpty()
  requested_by!: string;

  @ApiProperty({ example: '2026-10-13' })
  @IsString()
  @IsNotEmpty()
  date_requested!: string;

  @ApiPropertyOptional({ example: 'Running low ahead of the weekend rush.' })
  @IsOptional()
  @IsString()
  notes?: string;
}
