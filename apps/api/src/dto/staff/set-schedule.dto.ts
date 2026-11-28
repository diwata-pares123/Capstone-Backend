import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

// One weekday's shift for one staff member. Upserted — matches
// ManagerStaffProfilePage.jsx's Weekly Schedule table, which shows
// exactly one row per day, replaced in place when edited, not versioned.
export class SetScheduleDto {
  @ApiProperty({ example: 1, description: '0=Sunday .. 6=Saturday' })
  @IsInt()
  @Min(0)
  @Max(6)
  day_of_week!: number;

  @ApiPropertyOptional({
    example: '08:00',
    description: '24-hour HH:mm. Omit when is_day_off is true.',
  })
  @IsOptional()
  @IsString()
  shift_start?: string;

  @ApiPropertyOptional({
    example: '17:00',
    description: '24-hour HH:mm. Omit when is_day_off is true.',
  })
  @IsOptional()
  @IsString()
  shift_end?: string;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  is_day_off?: boolean;
}
