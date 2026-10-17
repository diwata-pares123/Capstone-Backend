import { ApiProperty, ApiPropertyOptional, ApiExtraModels, getSchemaPath } from '@nestjs/swagger';

// Documentation-only response shapes — see qr-tracking-responses.dto.ts for
// why these exist and why they're safe (no ValidationPipe/serializer acts
// on outgoing data). Field lists taken from apps/booking/src/booking.service.ts.

export class WaiverRecordDto {
  @ApiProperty() waiver_id!: string;
  @ApiProperty() booking_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiProperty() owner_id!: string;
  @ApiProperty() waiver_content!: string;
  @ApiProperty({ description: 'AES-256 encrypted ciphertext, not the raw signature' }) signature_data!: string;
  @ApiProperty() signed_at!: string;
}

export class SubmitWaiverResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() statusCode!: number;
  @ApiProperty() message!: string;
  @ApiProperty({ type: WaiverRecordDto }) waiver!: WaiverRecordDto;
}

export class KennelAvailabilityBreakdownEntryDto {
  @ApiProperty() total!: number;
  @ApiProperty() available!: number;
}

@ApiExtraModels(KennelAvailabilityBreakdownEntryDto)
export class CheckKennelAvailabilityResponseDto {
  @ApiProperty() total_kennels!: number;
  @ApiProperty() occupied_count!: number;
  @ApiProperty() available_count!: number;
  @ApiProperty({
    type: 'object',
    additionalProperties: { $ref: getSchemaPath(KennelAvailabilityBreakdownEntryDto) },
    description: 'Keyed dynamically by animal type, e.g. "dogs", "cats", "unknown"',
  })
  breakdown!: Record<string, KennelAvailabilityBreakdownEntryDto>;
}

export class CheckSlotAvailabilityResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() date!: string;
  @ApiProperty() service_type!: string;
  @ApiProperty({ type: [String] }) available_slots!: string[];
}

export class InventoryWarningDto {
  @ApiProperty() item_id!: string;
  @ApiProperty() item_name!: string;
  @ApiProperty() message!: string;
}

export class SubmitBookingResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiProperty({ example: 'Pending' }) status!: string;
  @ApiProperty() message!: string;
  @ApiPropertyOptional({ type: [InventoryWarningDto], description: 'Only present if projected demand exceeds stock for a mapped service type' })
  inventory_warning?: InventoryWarningDto[];
}

export class BookingRecordDto {
  @ApiProperty() booking_id!: string;
  @ApiProperty() owner_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiProperty() status!: string;
  @ApiProperty() service_type_id!: number;
  @ApiProperty({ example: 'grooming' }) service_type!: string;
  @ApiProperty() pet_name!: string;
  @ApiPropertyOptional({ description: 'Only present on booking/manage/list (staff), not booking/my-bookings' })
  owner_name?: string;
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Auto-balanced attendant/groomer, by service type. Tracking/display only — does not gate who can confirm.' })
  assigned_staff_id?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) assigned_staff_name?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Present on both booking/manage/list (staff) and booking/my-bookings (owner). Same value as the pet\'s qr_code_id — use directly as tracking/check-in\'s qr_string.' })
  pet_qr_code_id?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Present on both booking/manage/list (staff) and booking/my-bookings (owner) — needed to submit POST /feedback. Null until the booking is confirmed (ITIL trigger creates it on confirm) — null means not checkable-in yet, and feedback isn\'t submittable yet either.' })
  service_request_id?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, example: 'pending', description: 'Present on both booking/manage/list (staff) and booking/my-bookings (owner). Verified real progression: null (not confirmed) -> "pending" (confirmed, not checked in) -> "checked_in". Staff use it to decide whether to show Check-In, hide it, or show Check-Out instead; the owner can use it to decide whether leaving feedback makes sense yet.' })
  service_request_status?: string | null;
  @ApiProperty() booking_date!: string;
  @ApiProperty() appointment_time!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) pickup_time?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) confirmed_by?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) notes?: string | null;
  @ApiPropertyOptional() ai_generated?: boolean;
  @ApiPropertyOptional({ type: String, nullable: true }) ai_verification_status?: string | null;
  @ApiPropertyOptional({ example: 'unpaid', description: "unpaid | pending_review | paid | rejected — payment-proof status, independent of the booking's own operational status." })
  payment_status?: string;
  @ApiPropertyOptional({ type: Number, nullable: true, example: 850.0, description: 'The real computed total for this booking. Null for bookings made before this field existed.' })
  total_price?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true, example: 100.0, description: 'Fixed reservation fee due now — the same amount for every booking, set server-side. Null for bookings made before this field existed.' })
  amount_due_now?: number | null;
  @ApiPropertyOptional() created_at?: string;
  @ApiPropertyOptional() updated_at?: string;
}

export class BookingPaginationMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() page_size!: number;
  @ApiProperty() total!: number;
  @ApiProperty() total_pages!: number;
}

export class GetBookingListResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() total_bookings!: number;
  @ApiProperty({ type: [BookingRecordDto] }) bookings!: BookingRecordDto[];
  @ApiProperty({ type: BookingPaginationMetaDto }) pagination!: BookingPaginationMetaDto;
}

export class GetMyBookingsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [BookingRecordDto] }) data!: BookingRecordDto[];
  @ApiProperty({ type: BookingPaginationMetaDto }) pagination!: BookingPaginationMetaDto;
}

export class ConfirmBookingResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiProperty({ example: 'Confirmed' }) status!: string;
  @ApiProperty() service_request_id!: string;
  @ApiProperty() message!: string;
}

export class CancelBookingResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiProperty({ example: 'Cancelled' }) status!: string;
}

export class RescheduleBookingResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiProperty({ example: 'Pending' }) status!: string;
  @ApiProperty() booking_date!: string;
  @ApiProperty() time_slot!: string;
}
