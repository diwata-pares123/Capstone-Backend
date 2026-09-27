import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ExecutiveDashboardDto {
  @ApiProperty({ example: '06' })
  @IsString()
  @IsNotEmpty()
  month!: string;

  @ApiProperty({ example: '2026' })
  @IsString()
  @IsNotEmpty()
  year!: string;
}
