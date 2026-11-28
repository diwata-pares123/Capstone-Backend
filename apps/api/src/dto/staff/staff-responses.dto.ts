import {
  ApiProperty,
  ApiPropertyOptional,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';

export class ScheduleRowDto {
  @ApiProperty() schedule_id!: string;
  @ApiProperty() staff_id!: string;
  @ApiProperty() day_of_week!: number;
  @ApiPropertyOptional({ type: String, nullable: true }) shift_start?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) shift_end?:
    | string
    | null;
  @ApiProperty() is_day_off!: boolean;
  @ApiProperty() updated_at!: string;
}

export class ListScheduleResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [ScheduleRowDto] }) data!: ScheduleRowDto[];
}

// N+1 fix: bulk variant, keyed by staff_id instead of a flat array — lets
// the FE do a direct per-roster-row lookup instead of re-filtering.
@ApiExtraModels(ScheduleRowDto)
export class ListScheduleBulkResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({
    type: 'object',
    additionalProperties: {
      type: 'array',
      items: { $ref: getSchemaPath(ScheduleRowDto) },
    },
    description:
      'Keyed by staff_id — every requested id is present, as an empty array if that staff member has no schedule rows.',
  })
  data!: Record<string, ScheduleRowDto[]>;
}

export class SetScheduleResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: ScheduleRowDto }) data!: ScheduleRowDto;
}

export class AttendanceRowDto {
  @ApiProperty() attendance_id!: string;
  @ApiProperty() staff_id!: string;
  @ApiProperty() date!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) clock_in?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) clock_out?:
    | string
    | null;
  @ApiProperty({ enum: ['on_time', 'late', 'absent', 'on_leave'] })
  status!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Resolved name of the Front Desk/Manager who set this row manually, null for a normal self clock-in.',
  })
  marked_by?: string | null;
}

export class ListAttendanceResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [AttendanceRowDto] }) data!: AttendanceRowDto[];
}

// N+1 fix: bulk variant, keyed by staff_id — same reasoning as
// ListScheduleBulkResponseDto above.
@ApiExtraModels(AttendanceRowDto)
export class ListAttendanceBulkResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({
    type: 'object',
    additionalProperties: {
      type: 'array',
      items: { $ref: getSchemaPath(AttendanceRowDto) },
    },
    description:
      'Keyed by staff_id — every requested id is present, as an empty array if that staff member has no attendance rows.',
  })
  data!: Record<string, AttendanceRowDto[]>;
}

export class AttendanceActionResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: AttendanceRowDto }) data!: AttendanceRowDto;
}

export class StaffAssignmentDto {
  @ApiProperty() pet_id!: string;
  @ApiProperty() pet_name!: string;
  @ApiProperty() owner_name!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) owner_contact_number?:
    | string
    | null;
  @ApiProperty() service!: string;
  @ApiProperty() booking_id!: string;
}

export class ListAssignmentsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [StaffAssignmentDto] }) data!: StaffAssignmentDto[];
}
