import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class DailyActivityDto {
  @ApiProperty({ example: '2026-06-21' })
  @IsString()
  @IsNotEmpty()
  target_date!: string;
}
