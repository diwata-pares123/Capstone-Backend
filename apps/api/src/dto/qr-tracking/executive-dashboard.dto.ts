import { ApiProperty } from '@nestjs/swagger';

export class ExecutiveDashboardDto {
  @ApiProperty({ example: '06' })
  month!: string;

  @ApiProperty({ example: '2026' })
  year!: string;
}
