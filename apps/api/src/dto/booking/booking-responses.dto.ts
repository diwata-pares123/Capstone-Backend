import {
  ApiProperty,
  ApiPropertyOptional,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';

// Documentation-only response shapes — see qr-tracking-responses.dto.ts for
// why these exist and why they're safe (no ValidationPipe/serializer acts
// on outgoing data). Field lists taken from apps/booking/src/booking.service.ts.

export class WaiverRecordDto {
  @ApiProperty() waiver_id!: string;
  @ApiProperty() booking_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiProperty() owner_id!: string;
  @ApiProperty() waiver_content!: string;
  @ApiProperty({
    description: 'AES-256 encrypted ciphertext, not the raw signature',
  })
  signature_data!: string;
  @ApiProperty() signed_at!: string;
}

export class SubmitWaiverResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() statusCode!: number;
  @ApiProperty() message!: string;
  @ApiProperty({ type: WaiverRecordDto }) waiver!: WaiverRecordDto;
}

export class StyleReferenceRecordDto {
  @ApiProperty() reference_id!: string;
  @ApiProperty() booking_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiProperty() owner_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) notes?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) image_path?:
    | string
    | null;
}

export class SubmitStyleReferenceResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() statusCode!: number;
  @ApiProperty() message!: string;
  @ApiProperty({ type: StyleReferenceRecordDto }) style_reference!: StyleReferenceRecordDto;
}

export class WaiverReviewRecordDto extends WaiverRecordDto {
  @ApiProperty({ enum: ['pending_review', 'verified', 'rejected'] })
  status!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) scan_path?:
    | string
    | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Signed URL to view the scan, valid 10 minutes.',
  })
  scan_url?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reviewed_by?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reviewed_at?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reject_reason?:
    | string
    | null;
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
    additionalProperties: {
      $ref: getSchemaPath(KennelAvailabilityBreakdownEntryDto),
    },
    description:
      'Keyed dynamically by animal type, e.g. "dogs", "cats", "unknown"',
  })
  breakdown!: Record<string, KennelAvailabilityBreakdownEntryDto>;
}

export class CheckSlotAvailabilityResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() date!: string;
  @ApiProperty() service_type!: string;
  @ApiProperty({ type: [String] }) available_slots!: string[];
  @ApiProperty({
    description: 'True if the whole day is closed for this service.',
  })
  closed!: boolean;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Only set when closed is true.',
  })
  closure_reason?: string | null;
}

export class AvailabilityBlockRecordDto {
  @ApiProperty() block_id!: string;
  @ApiProperty() block_date!: string;
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Null means "all services".',
  })
  service_type_id?: number | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Null means the whole day is closed.',
  })
  time_slot?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reason?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) created_by?:
    | string
    | null;
  @ApiProperty() created_at!: string;
}

export class CreateAvailabilityBlockResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: AvailabilityBlockRecordDto })
  data!: AvailabilityBlockRecordDto;
  @ApiProperty() message!: string;
}

export class RemoveAvailabilityBlockResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
}

export class ListAvailabilityBlocksResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [AvailabilityBlockRecordDto] })
  data!: AvailabilityBlockRecordDto[];
}

export class ReassignStaffResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) assigned_staff_id?:
    | string
    | null;
  @ApiProperty() message!: string;
}

export class InventoryWarningDto {
  @ApiProperty() item_id!: string;
  @ApiProperty() item_name!: string;
  @ApiProperty() message!: string;
}

export class SubmitBookingResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiProperty({ example: 'pending' }) status!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2026-11-07T09:15:00.000Z',
    description:
      '15-minute payment-proof-upload window -- after this, the slot may be auto-released (status flips to "expired") if no proof has been uploaded yet. Uploading proof (even late, if the slot is still unclaimed) clears this automatically.',
  })
  payment_deadline?: string | null;
  @ApiProperty() message!: string;
  @ApiProperty({
    example: 800,
    description:
      'The real total, computed server-side from size/type_option/hourly_duration/training_type/add_on_keys (or the client-sent value, for service_type "essentials" only).',
  })
  total_price!: number;
  @ApiPropertyOptional({
    type: [String],
    description:
      'Selected add-on keys that have no fixed price (e.g. detangle_extreme) — contributed 0 to total_price and still need a staff follow-up. Omitted entirely if none were selected.',
  })
  unpriced_addons?: string[];
  @ApiPropertyOptional({
    type: [InventoryWarningDto],
    description:
      'Only present if projected demand exceeds stock for a mapped service type',
  })
  inventory_warning?: InventoryWarningDto[];
}

export class BookingRecordDto {
  @ApiProperty() booking_id!: string;
  @ApiProperty() owner_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiProperty({
    enum: ['pending', 'confirmed', 'cancelled', 'expired'],
    example: 'pending',
    description:
      '"expired" means the 15-minute payment-proof-upload window passed with no proof uploaded and the slot was auto-released -- distinct from "cancelled" (a deliberate cancel, never silently reinstated). An "expired" booking is reinstated automatically if proof is uploaded late and the slot is still unclaimed.',
  })
  status!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2026-11-07T09:15:00.000Z',
    description:
      'Deadline for uploading payment proof before this booking auto-expires. Null once proof has been uploaded (any outcome) or for bookings made before this field existed.',
  })
  payment_deadline?: string | null;
  @ApiProperty() service_type_id!: number;
  @ApiProperty({ example: 'grooming' }) service_type!: string;
  @ApiProperty() pet_name!: string;
  @ApiPropertyOptional({
    description:
      'Only present on booking/manage/list (staff), not booking/my-bookings',
  })
  owner_name?: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Auto-balanced attendant/groomer, by service type. Tracking/display only — does not gate who can confirm.',
  })
  assigned_staff_id?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) assigned_staff_name?:
    | string
    | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      "Present on both booking/manage/list (staff) and booking/my-bookings (owner). Same value as the pet's qr_code_id — use directly as tracking/check-in's qr_string.",
  })
  pet_qr_code_id?: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      "Present on both booking/manage/list (staff) and booking/my-bookings (owner) — needed to submit POST /feedback. Null until the booking is confirmed (ITIL trigger creates it on confirm) — null means not checkable-in yet, and feedback isn't submittable yet either.",
  })
  service_request_id?: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'pending',
    description:
      'Present on both booking/manage/list (staff) and booking/my-bookings (owner). Verified real progression: null (not confirmed) -> "pending" (confirmed, not checked in) -> "checked_in". Staff use it to decide whether to show Check-In, hide it, or show Check-Out instead; the owner can use it to decide whether leaving feedback makes sense yet.',
  })
  service_request_status?: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    enum: ['pending_review', 'verified', 'rejected'],
    description:
      'Null if the owner chose manual-at-check-in (or hasn\'t booked through the new flow yet). "rejected" now falls back to manual automatically — not a re-upload prompt.',
  })
  waiver_status?: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Only present when waiver_status is "rejected" — show as context, not an action needed.',
  })
  waiver_reject_reason?: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Grooming style/cut notes left by the owner at booking time — staff-visible only, groomer/attendant reads this in the Grooming Notes panel.',
  })
  style_reference_notes?: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Signed URL to the owner-uploaded style reference photo, valid 10 minutes. Null if none was uploaded.',
  })
  style_reference_image_url?: string | null;
  @ApiProperty() booking_date!: string;
  @ApiProperty() appointment_time!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) pickup_time?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) confirmed_by?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) notes?: string | null;
  @ApiPropertyOptional() ai_generated?: boolean;
  @ApiPropertyOptional({ type: String, nullable: true })
  ai_verification_status?: string | null;
  @ApiPropertyOptional({
    example: 'unpaid',
    description:
      "unpaid | pending_review | paid | rejected — payment-proof status, independent of the booking's own operational status.",
  })
  payment_status?: string;
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 850.0,
    description:
      'The real computed total for this booking. Null for bookings made before this field existed.',
  })
  total_price?: number | null;
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 100.0,
    description:
      'Fixed reservation fee due now — the same amount for every booking, set server-side. Null for bookings made before this field existed.',
  })
  amount_due_now?: number | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    enum: ['pending', 'approved', 'rejected'],
    description: 'Null if no discount has ever been requested on this booking.',
  })
  discount_status?: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true, example: 15 })
  discount_percent?: number | null;
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 127.5,
    description:
      'Resolved server-side from total_price at request time — never the client-typed amount.',
  })
  discount_amount?: number | null;
  @ApiPropertyOptional({ type: String, nullable: true }) discount_reason?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  discount_decision_note?: string | null;
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 722.5,
    description:
      'total_price minus discount_amount if discount_status is "approved"; otherwise equal to total_price. total_price itself is never overwritten.',
  })
  discounted_total?: number | null;
  @ApiPropertyOptional() created_at?: string;
  @ApiPropertyOptional() updated_at?: string;
}

export class BookingPaginationMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() page_size!: number;
  @ApiProperty() total!: number;
  @ApiProperty() total_pages!: number;
}

export class ListWaiversResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [WaiverReviewRecordDto] })
  data!: WaiverReviewRecordDto[];
  @ApiProperty({ type: BookingPaginationMetaDto })
  pagination!: BookingPaginationMetaDto;
}

export class ReviewWaiverResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: WaiverReviewRecordDto }) data!: WaiverReviewRecordDto;
  @ApiProperty() message!: string;
}

export class GetBookingListResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() total_bookings!: number;
  @ApiProperty({ type: [BookingRecordDto] }) bookings!: BookingRecordDto[];
  @ApiProperty({ type: BookingPaginationMetaDto })
  pagination!: BookingPaginationMetaDto;
}

export class GetMyBookingsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [BookingRecordDto] }) data!: BookingRecordDto[];
  @ApiProperty({ type: BookingPaginationMetaDto })
  pagination!: BookingPaginationMetaDto;
}

export class ConfirmBookingResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiProperty({ example: 'Confirmed' }) status!: string;
  @ApiProperty() service_request_id!: string;
  @ApiProperty({
    description:
      'Used server-side to notify the owner the booking is confirmed — not otherwise meaningful to the caller.',
  })
  owner_id!: string;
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

export class RequestDiscountResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiProperty({ example: 'pending' }) discount_status!: string;
  @ApiProperty() discount_percent!: number;
  @ApiProperty({
    description: "Resolved server-side from the booking's real total_price.",
  })
  discount_amount!: number;
  @ApiProperty() message!: string;
}

export class ReviewDiscountResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() booking_id!: string;
  @ApiProperty({ example: 'approved' }) discount_status!: string;
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Only present when approved.',
  })
  discounted_total?: number | null;
  @ApiProperty() message!: string;
}
