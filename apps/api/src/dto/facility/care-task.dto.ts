import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

// Field names and allowed values match
// Capstone-Frontend/frontend/src/utils/facilityCareStore.js exactly
// (CARE_TYPES, ASSIGNEES, WEEKDAYS, DEFAULT_TASKS) — this DTO exists only
// to replace that file's localStorage calls with real API calls, so the
// shape has to match what the FE already sends, not a redesign.
export class CareTaskDto {
  @ApiProperty({
    example: 'disinfection',
    enum: [
      'disinfection',
      'sanitation',
      'aircon',
      'feeding',
      'potty_break',
      'cctv_checkin',
    ],
  })
  @IsIn([
    'disinfection',
    'sanitation',
    'aircon',
    'feeding',
    'potty_break',
    'cctv_checkin',
  ])
  type!: string;

  @ApiProperty({ example: 'Disinfect grooming tables & tools' })
  @IsString()
  @IsNotEmpty()
  title!: string;

  @ApiProperty({ example: 'Grooming Room' })
  @IsString()
  @IsNotEmpty()
  area!: string;

  @ApiProperty({
    example: 'Pet Groomer',
    enum: [
      'Pet Attendant',
      'Pet Groomer',
      'Front Desk',
      'All Staff',
      'Aircon Technician',
    ],
  })
  @IsIn([
    'Pet Attendant',
    'Pet Groomer',
    'Front Desk',
    'All Staff',
    'Aircon Technician',
  ])
  assignee!: string;

  @ApiProperty({ example: '18:00', description: '24-hour HH:mm' })
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'time must be in 24-hour HH:mm format',
  })
  time!: string;

  @ApiProperty({
    example: 'daily',
    enum: ['daily', 'weekly', 'monthly', 'once'],
  })
  @IsIn(['daily', 'weekly', 'monthly', 'once'])
  frequency!: string;

  // Required only when frequency = 'weekly'. Checked in the service, not
  // here — class-validator's conditional validators make this harder to
  // read than one explicit check alongside the other frequency fields.
  @ApiProperty({
    example: [3, 6],
    required: false,
    description: "Required when frequency is 'weekly'. 0=Sun..6=Sat.",
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  weekdays?: number[];

  @ApiProperty({
    example: 15,
    required: false,
    description: "Required when frequency is 'monthly'.",
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  day_of_month?: number;

  @ApiProperty({
    example: 3,
    required: false,
    description: "Required when frequency is 'monthly'.",
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  every_months?: number;

  @ApiProperty({
    example: '2026-07-15',
    required: false,
    description:
      "Required when frequency is 'monthly' (recurrence anchor). Optional cutoff for other frequencies.",
  })
  @IsOptional()
  @IsString()
  start_date?: string;

  @ApiProperty({
    example: '2026-12-25',
    required: false,
    description: "Required when frequency is 'once'.",
  })
  @IsOptional()
  @IsString()
  once_date?: string;

  @ApiProperty({
    example: 'Move pets to the play area before starting the cycle.',
    required: false,
  })
  @IsOptional()
  @IsString()
  notes?: string;
}
