import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Documentation-only response shapes for Swagger. These classes are never
// used to validate or transform actual responses (no ValidationPipe/
// ClassSerializerInterceptor is applied to outgoing data) — they exist only
// so @ApiResponse({ type }) can generate an accurate schema. Field lists are
// taken directly from apps/qr-tracking/src/qr-tracking.service.ts — only
// fields the service code actually reads or writes are included.

export class PetRecordDto {
  @ApiProperty() pet_id!: string;
  @ApiProperty() owner_id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() species!: string;
  @ApiPropertyOptional() breed?: string;
  @ApiPropertyOptional() birthdate?: string;
  @ApiPropertyOptional() age?: number;
  @ApiProperty() weight_kg!: number;
  @ApiPropertyOptional() size?: string;
  @ApiPropertyOptional() sex?: string;
  @ApiPropertyOptional() photo_url?: string;
  @ApiPropertyOptional() vaccination_status?: string;
  @ApiPropertyOptional() allergies?: string;
  @ApiPropertyOptional() medications?: string;
  @ApiPropertyOptional() dietary_restrictions?: string;
  @ApiPropertyOptional() temperament?: string;
  @ApiPropertyOptional() social_preference?: string;
  @ApiPropertyOptional() triggers?: string;
  @ApiPropertyOptional() compatibility?: string;
  @ApiPropertyOptional() qr_code_url?: string;
  @ApiPropertyOptional() qr_code_id?: string;
  @ApiProperty() is_active!: boolean;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class PaginationMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() page_size!: number;
  @ApiProperty() total!: number;
  @ApiProperty() total_pages!: number;
}

export class CreatePetResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() pet_id!: string;
  @ApiProperty() message!: string;
}

export class GetMyPetsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [PetRecordDto] }) data!: PetRecordDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination!: PaginationMetaDto;
}

export class DeactivatePetResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ example: 'Pet profile deleted.' }) message!: string;
}

export class UpdatePetResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: PetRecordDto }) data!: PetRecordDto;
  @ApiProperty({ example: 'Pet profile updated successfully.' })
  message!: string;
}

// Matches ManagerPetProfilesPage.jsx's table columns exactly (Pet ID, Pet,
// Breed, Type, Owner, Contact) — PetRecordDto plus the owner fields that
// page needs and the per-owner pet endpoint has no reason to resolve.
export class StaffPetRecordDto extends PetRecordDto {
  @ApiProperty() owner_name!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) owner_contact_number?:
    | string
    | null;
}

export class GetAllPetsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [StaffPetRecordDto] }) data!: StaffPetRecordDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination!: PaginationMetaDto;
}

export class GenerateQrResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() qr_string!: string;
  @ApiProperty({ type: PetRecordDto }) pet!: PetRecordDto;
}

export class LookupQrResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: PetRecordDto }) data!: PetRecordDto;
}

export class KennelRecordDto {
  @ApiProperty() kennel_id!: string;
  @ApiProperty() kennel_number!: number;
  @ApiProperty() room!: string;
  @ApiPropertyOptional() animal_type?: string;
  @ApiProperty() status!: string;
  @ApiPropertyOptional() current_pet_id?: string | null;
}

export class ServiceRequestRecordDto {
  @ApiProperty() request_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiPropertyOptional() kennel_id?: string;
  @ApiProperty() status!: string;
  @ApiPropertyOptional() check_in_timestamp?: string;
  @ApiPropertyOptional() check_out_timestamp?: string;
  @ApiProperty() created_at!: string;
}

export class CheckInKennelSummaryDto {
  @ApiProperty() kennel_id!: string;
  @ApiProperty() kennel_number!: number;
  @ApiProperty() room!: string;
}

export class ProcessCheckInDataDto {
  @ApiProperty({ type: PetRecordDto }) pet_profile!: PetRecordDto;
  @ApiProperty({ type: CheckInKennelSummaryDto })
  assigned_kennel!: CheckInKennelSummaryDto;
  @ApiProperty({ type: ServiceRequestRecordDto })
  service_request!: ServiceRequestRecordDto;
}

export class ProcessCheckInResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
  @ApiProperty({ type: ProcessCheckInDataDto }) data!: ProcessCheckInDataDto;
}

export class CheckOutKennelResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() kennel_id!: string;
  @ApiProperty() message!: string;
}

export class ReassignKennelResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() from_kennel_id!: string;
  @ApiProperty() to_kennel_id!: string;
  @ApiProperty() message!: string;
}

export class CheckOutBulkResultItemDto {
  @ApiProperty() kennel_id!: string;
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
}

export class CheckOutBulkResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() released_count!: number;
  @ApiProperty() failed_count!: number;
  @ApiProperty({ type: [CheckOutBulkResultItemDto] })
  results!: CheckOutBulkResultItemDto[];
}

export class GetKennelListResponseDto {
  // GAP FIX: unlike every other endpoint in this controller, the service
  // method returns buildPaginatedResponse(...) directly with no `success`
  // wrapper — that's the real shape, not an oversight here.
  @ApiProperty({ type: [KennelRecordDto] }) data!: KennelRecordDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination!: PaginationMetaDto;
}

export class ScanKennelPetDto {
  @ApiProperty() pet_id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() owner_id!: string;
  @ApiProperty() owner_name!: string;
}

export class ScanKennelResponseDto {
  @ApiProperty() success!: boolean;
  // Only present on a successful scan — an unregistered/vacant kennel or
  // missing pet returns { success: false, reason, message } with none of these.
  @ApiPropertyOptional() service_request_id?: string;
  @ApiPropertyOptional({ type: ScanKennelPetDto }) pet?: ScanKennelPetDto;
  @ApiPropertyOptional() current_status?: string;
  @ApiPropertyOptional() message?: string;
  // 'not_found' (this QR doesn't match any kennel) vs 'not_occupied' (a
  // real kennel with no pet checked in right now) -- lets the frontend
  // show a routine "nothing here" state differently from a real error.
  @ApiPropertyOptional({ enum: ['not_found', 'not_occupied'] }) reason?: string;
}

export class LogActivityResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() log_id!: string;
  @ApiProperty() activity_type!: string;
  @ApiProperty() timestamp!: string;
  @ApiProperty() message!: string;
}

export class UpdateStatusResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() previous_status!: string;
  @ApiProperty() new_status!: string;
  @ApiProperty() message!: string;
}

export class ActivityFeedItemDto {
  @ApiProperty() log_id!: string;
  @ApiProperty() activity_type!: string;
  @ApiProperty() notes!: string;
  @ApiProperty() timestamp!: string;
  @ApiProperty() logged_by_name!: string;
}

// One real checked-in visit (= one service_request), with its own logged
// activities -- replaces the old flat activity_feed so the frontend can
// build a genuine per-stay, day-by-day view instead of a hardcoded one.
export class ActivityFeedStayDto {
  @ApiProperty() service_request_id!: string;
  @ApiProperty() booking_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) service_type?:
    | string
    | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) kennel_number?:
    | number
    | null;
  @ApiProperty() status!: string;
  @ApiProperty() check_in_timestamp!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) check_out_timestamp?:
    | string
    | null;
  @ApiProperty({ type: [ActivityFeedItemDto] })
  activities!: ActivityFeedItemDto[];
}

export class GetActivityFeedResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() pet_id!: string;
  @ApiProperty() current_status!: string;
  @ApiProperty({ type: [ActivityFeedStayDto] })
  stays!: ActivityFeedStayDto[];
}

export class LiveUpdateRecordDto {
  @ApiProperty() update_id!: string;
  @ApiProperty() booking_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) pet_id?: string | null;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) caption?:
    | string
    | null;
  @ApiProperty() sent_by!: string;
  @ApiProperty() created_at!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Signed URL to the photo, valid 10 minutes.',
  })
  media_url?: string | null;
}

export class CreateLiveUpdateResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: LiveUpdateRecordDto }) data!: LiveUpdateRecordDto;
}

export class ListLiveUpdatesResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [LiveUpdateRecordDto] }) data!: LiveUpdateRecordDto[];
}

// =====================================
// PHOTO AI CHECK
// =====================================

const PHOTO_AI_MODES = ['off', 'shadow', 'on'];
const PHOTO_AI_STATUSES = ['passed', 'needs_review', 'flagged', 'unchecked'];

export class PhotoAiSettingsResponseDto {
  @ApiProperty({ enum: PHOTO_AI_MODES }) mode!: string;
}

export class SetPhotoAiSettingsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ enum: PHOTO_AI_MODES }) status!: string;
}

// GAP FIX note: unlike every other endpoint in this controller, this is
// consumed directly by Capstone-AI's already-built-and-tested poller --
// a bare array, not {success, data}. Confirmed against that repo's
// app/photo_check/schemas.py (PendingPhotoCheck, strict pydantic model).
export class PendingPhotoCheckDto {
  @ApiProperty() update_id!: string;
  @ApiProperty() booking_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) pet_species?:
    | string
    | null;
  @ApiProperty() title!: string;
  @ApiProperty({ description: 'Signed URL to the photo, valid 10 minutes.' })
  media_url!: string;
  @ApiProperty() created_at!: string;
}

export class PostPhotoCheckResultResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ enum: PHOTO_AI_STATUSES }) status!: string;
}

export class PhotoAiCheckRecordDto {
  @ApiProperty() update_id!: string;
  @ApiProperty() booking_id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: PHOTO_AI_STATUSES }) status!: string;
  @ApiPropertyOptional() match?: boolean;
  @ApiPropertyOptional() confidence?: number;
  @ApiPropertyOptional() observed?: string;
  @ApiPropertyOptional() reason?: string;
  @ApiPropertyOptional() model?: string;
  @ApiPropertyOptional({ enum: ['shadow', 'on'] }) mode_at_check?: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    enum: ['confirmed_issue', 'false_alarm'],
  })
  review_outcome?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reviewed_by?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reviewed_at?:
    | string
    | null;
  @ApiProperty() created_at!: string;
}

export class GetAiCheckQueueResponseDto {
  @ApiProperty({ type: [PhotoAiCheckRecordDto] })
  data!: PhotoAiCheckRecordDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination!: PaginationMetaDto;
}

export class ReviewAiCheckResponseDto {
  @ApiProperty() success!: boolean;
}

export class AiCheckReportDataDto {
  @ApiProperty() total!: number;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    example: { passed: 10, needs_review: 2, flagged: 1 },
  })
  by_status!: Record<string, number>;
  @ApiProperty() confirmed_issues!: number;
  @ApiProperty() false_alarms!: number;
}

export class GetAiCheckReportResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: AiCheckReportDataDto }) data!: AiCheckReportDataDto;
}

export class LiveUpdateAiCheckSummaryDto {
  @ApiProperty({ enum: PHOTO_AI_STATUSES }) status!: string;
  @ApiPropertyOptional() confidence?: number;
  @ApiPropertyOptional() reason?: string;
}

// GET tracking/live-updates/:pet_id's response for roles 1/2 only --
// roles 3/4 get LiveUpdateRecordDto with no ai_check field at all
// (enforced in the service layer, not just this doc).
export class LiveUpdateRecordWithAiCheckDto extends LiveUpdateRecordDto {
  @ApiPropertyOptional({ type: LiveUpdateAiCheckSummaryDto, nullable: true })
  ai_check?: LiveUpdateAiCheckSummaryDto | null;
}

export class ListLiveUpdatesWithAiCheckResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [LiveUpdateRecordWithAiCheckDto] })
  data!: LiveUpdateRecordWithAiCheckDto[];
}

export class SubmitFeedbackResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() feedback_id!: string;
  @ApiProperty() message!: string;
}

export class FeedbackItemDto {
  @ApiProperty() feedback_id!: string;
  @ApiProperty() pet_name!: string;
  @ApiProperty() owner_name!: string;
  @ApiProperty() rating!: number;
  @ApiPropertyOptional() comments?: string;
  @ApiProperty() submitted_at!: string;
}

export class GetFeedbackResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [FeedbackItemDto] }) data!: FeedbackItemDto[];
}

export class DailyActivityItemDto {
  @ApiProperty() log_id!: string;
  @ApiProperty() time!: string;
  @ApiProperty() pet_name!: string;
  @ApiProperty() activity_type!: string;
  @ApiProperty() logged_by!: string;
}

export class GetDailyActivityResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() report_date!: string;
  @ApiProperty() total_activities_logged!: number;
  @ApiProperty({ type: [DailyActivityItemDto] }) data!: DailyActivityItemDto[];
}

export class SlaBreachItemDto {
  @ApiProperty() request_id!: string;
  @ApiPropertyOptional() pet_name?: string;
  @ApiProperty() breach_reason!: string;
}

export class GetSlaComplianceResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() period!: string;
  @ApiProperty() total_service_requests!: number;
  @ApiProperty() sla_met_count!: number;
  @ApiProperty() sla_breached_count!: number;
  @ApiProperty() compliance_rate_percentage!: number;
  @ApiProperty({ type: [SlaBreachItemDto] }) data!: SlaBreachItemDto[];
}

export class PhotoTaskBreachItemDto {
  @ApiProperty() booking_id!: string;
  @ApiPropertyOptional() pet_name?: string;
  @ApiProperty() breach_reason!: string;
}

export class GetPhotoTaskComplianceResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() period!: string;
  @ApiProperty() total_bookings!: number;
  @ApiProperty() photo_task_met_count!: number;
  @ApiProperty() photo_task_breached_count!: number;
  @ApiProperty() compliance_rate_percentage!: number;
  @ApiProperty({ type: [PhotoTaskBreachItemDto] })
  data!: PhotoTaskBreachItemDto[];
}

export class ExecutiveOverviewDto {
  @ApiProperty() total_active_pets_today!: number;
  @ApiProperty() average_customer_rating!: number;
  @ApiProperty() previous_clients_count!: number;
  @ApiProperty() new_clients_this_month!: number;
  @ApiProperty({
    description:
      'Paid billing invoices + non-cancelled shop orders, for the given month/year.',
  })
  total_revenue!: number;
  @ApiProperty({
    description:
      'Bookings whose booking_date falls within the given month/year (scheduled for, not submitted during).',
  })
  total_bookings!: number;
  @ApiProperty({
    description:
      'total_revenue divided by (paid invoices + non-cancelled orders) for the period. 0 if no transactions.',
  })
  average_order_value!: number;
}

export class MonthlyTrendItemDto {
  @ApiProperty() week!: string;
  @ApiProperty() completed_services!: number;
  @ApiProperty() inventory_cost_estimate!: number;
}

export class MonthlyRevenueTrendItemDto {
  @ApiProperty({ example: 'Jun' }) month!: string;
  @ApiProperty({ example: 2026 }) year!: number;
  @ApiProperty() amount!: number;
}

export class RevenueBreakdownItemDto {
  @ApiProperty({
    example: 'grooming',
    description:
      'Real service_type name (grooming/boarding/daycare/training/vet_consultations/essentials) or "shop". Only categories with actual revenue in the period are included.',
  })
  category!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({
    description: 'Percentage of total_revenue, one decimal place.',
  })
  percentage!: number;
}

export class TopProductItemDto {
  @ApiProperty() item_id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() quantity_sold!: number;
  @ApiProperty() revenue!: number;
}

export class GetExecutiveDashboardResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() period!: string;
  @ApiProperty({ type: ExecutiveOverviewDto }) overview!: ExecutiveOverviewDto;
  @ApiProperty({ type: [MonthlyTrendItemDto] })
  monthly_trend!: MonthlyTrendItemDto[];
  @ApiProperty({
    type: [MonthlyRevenueTrendItemDto],
    description: '6-month trailing window ending at the requested month/year.',
  })
  monthly_revenue_trend!: MonthlyRevenueTrendItemDto[];
  @ApiProperty({ type: [RevenueBreakdownItemDto] })
  revenue_breakdown!: RevenueBreakdownItemDto[];
  @ApiProperty({
    type: [TopProductItemDto],
    description:
      'Top 5 shop products by quantity sold, for the requested month/year. Empty array if no sales.',
  })
  top_products!: TopProductItemDto[];
}
