import { ApiProperty } from '@nestjs/swagger';

export class DailyActivityDto {
  @ApiProperty({ example: '2026-06-21' })
  target_date!: string;
}
