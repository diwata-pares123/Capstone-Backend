import {
  ApiProperty,
  ApiPropertyOptional,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';

// Documentation-only response shapes for Swagger — see
// qr-tracking-responses.dto.ts for why these exist and why they're safe.

export class CareTaskRecordDto {
  @ApiProperty() task_id!: string;
  @ApiProperty() type!: string;
  @ApiProperty() title!: string;
  @ApiProperty() area!: string;
  @ApiProperty() assignee!: string;
  @ApiProperty() time!: string;
  @ApiProperty() frequency!: string;
  @ApiPropertyOptional({ type: [Number] }) weekdays?: number[];
  @ApiPropertyOptional({ type: Number, nullable: true }) day_of_month?:
    | number
    | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) every_months?:
    | number
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) start_date?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) once_date?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) notes?: string | null;
  @ApiProperty() created_by!: string;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class ListCareTasksResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [CareTaskRecordDto] }) data!: CareTaskRecordDto[];
}

export class SaveCareTaskResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: CareTaskRecordDto }) data!: CareTaskRecordDto;
}

export class DeleteCareTaskResponseDto {
  @ApiProperty() success!: boolean;
}

export class CareCompletionRecordDto {
  @ApiProperty() task_id!: string;
  @ApiProperty() date!: string;
  @ApiProperty() by!: string;
  @ApiProperty() at!: string;
}

export class ListCareCompletionsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [CareCompletionRecordDto] })
  data!: CareCompletionRecordDto[];
}

export class SetCareCompletionResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: CareCompletionRecordDto, nullable: true })
  data?: CareCompletionRecordDto | null;
}

export class RoutineCompletionRecordDto {
  @ApiProperty() booking_id!: string;
  @ApiProperty() step_key!: string;
  @ApiProperty() by!: string;
  @ApiProperty() at!: string;
}

export class ListRoutineCompletionsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [RoutineCompletionRecordDto] })
  data!: RoutineCompletionRecordDto[];
}

export class SetRoutineCompletionResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: RoutineCompletionRecordDto, nullable: true })
  data?: RoutineCompletionRecordDto | null;
}

export class RoutineTaxonomyStepDto {
  @ApiProperty({
    description:
      'Stable, content-derived key -- the exact value set_routine_completion expects.',
  })
  step_key!: string;
  @ApiProperty() category!: string;
  @ApiProperty() title!: string;
  @ApiProperty() note!: string;
  @ApiProperty({
    description:
      '24h HH:MM, may roll past midnight for an overnight hotel stay.',
  })
  scheduled_time!: string;
}

export class RoutineTaxonomyDto {
  @ApiProperty() booking_id!: string;
  @ApiProperty() service_type!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Real selection for this booking, e.g. "Full Grooming" or "Hourly" -- drives which variant steps appear below.',
  })
  type_option?: string | null;
  @ApiProperty({ type: [String] }) add_on_keys!: string[];
  @ApiProperty({
    type: [RoutineTaxonomyStepDto],
    description:
      'Full variant-aware routine -- includes full-shave/group-play/reheat/hourly steps when the real booking selected them.',
  })
  steps!: RoutineTaxonomyStepDto[];
}

export class GetRoutineTaxonomyResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: RoutineTaxonomyDto }) data!: RoutineTaxonomyDto;
}

export class BelongingsRecordDto {
  @ApiProperty() booking_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) basket?: string | null;
  @ApiProperty({ type: [String] }) items!: string[];
  @ApiPropertyOptional({ type: String, nullable: true }) note?: string | null;
  @ApiProperty({
    description:
      "The staff member's display name, resolved server-side — not a raw user_id.",
  })
  recorded_by!: string;
  @ApiProperty() recorded_at!: string;
}

export class GetBelongingsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: BelongingsRecordDto, nullable: true })
  data?: BelongingsRecordDto | null;
}

export class SaveBelongingsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: BelongingsRecordDto }) data!: BelongingsRecordDto;
}

// N+1 fix: bulk variant, keyed by booking_id — same reasoning as the
// staff schedule/attendance bulk DTOs.
@ApiExtraModels(BelongingsRecordDto)
export class GetBelongingsBulkResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({
    type: 'object',
    additionalProperties: { $ref: getSchemaPath(BelongingsRecordDto) },
    description:
      'Keyed by booking_id — only bookings that actually have recorded belongings are present as keys; a booking with none is simply absent, not null.',
  })
  data!: Record<string, BelongingsRecordDto>;
}
