import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

// Front Desk/Manager setting or correcting another staff member's
// attendance row directly — the only path to 'absent' or 'on_leave',
// which can't be inferred from clock-in behavior (business decision).
export class MarkAttendanceDto {
  @ApiProperty({ example: '2026-10-08', description: 'YYYY-MM-DD' })
  @IsString()
  @IsNotEmpty()
  date!: string;

  @ApiProperty({
    example: 'on_leave',
    enum: ['on_time', 'late', 'absent', 'on_leave'],
  })
  @IsIn(['on_time', 'late', 'absent', 'on_leave'])
  status!: string;

  @ApiPropertyOptional({
    example: '08:05',
    description: '24-hour HH:mm, only if correcting a real clock-in',
  })
  @IsOptional()
  @IsString()
  clock_in?: string;

  @ApiPropertyOptional({
    example: '17:02',
    description: '24-hour HH:mm, only if correcting a real clock-out',
  })
  @IsOptional()
  @IsString()
  clock_out?: string;
}
