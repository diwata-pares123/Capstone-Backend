import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Documentation-only response shapes — see qr-tracking-responses.dto.ts for
// why these exist and why they're safe. Field lists taken directly from
// apps/billing-service/src/billing-service.service.ts's new payment-proof
// methods.

export class UploadPaymentProofResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() proof_id!: string;
  @ApiProperty({ example: 'booking' }) reference_type!: string;
  @ApiProperty() reference_id!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ example: '1234567890123' }) reference_number!: string;
  @ApiProperty({ example: 'pending_review' }) status!: string;
  @ApiProperty() created_at!: string;
  @ApiProperty() message!: string;
}

export class MyPaymentProofDto {
  @ApiProperty() proof_id!: string;
  @ApiProperty({ example: 'booking' }) reference_type!: string;
  @ApiProperty() reference_id!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ example: '1234567890123' }) reference_number!: string;
  @ApiProperty({ example: 'pending_review' }) status!: string;
  @ApiPropertyOptional() reject_reason?: string;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class GetMyPaymentProofsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [MyPaymentProofDto] }) data!: MyPaymentProofDto[];
}

export class PaymentProofQueueItemDto extends MyPaymentProofDto {
  @ApiProperty() owner_id!: string;
  @ApiProperty() customer_name!: string;
  @ApiPropertyOptional({
    description: 'Short-lived signed URL (10 min) to view the screenshot.',
  })
  screenshot_url?: string;
  @ApiPropertyOptional() reviewed_by?: string;
}

export class PaginationMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() page_size!: number;
  @ApiProperty() total!: number;
  @ApiProperty() total_pages!: number;
}

export class GetPaymentProofsResponseDto {
  @ApiProperty({ type: [PaymentProofQueueItemDto] })
  data!: PaymentProofQueueItemDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination!: PaginationMetaDto;
}

export class ReviewPaymentProofResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() proof_id!: string;
  @ApiProperty({ example: 'booking' }) reference_type!: string;
  @ApiProperty() reference_id!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ example: '1234567890123' }) reference_number!: string;
  @ApiProperty({ example: 'approved' }) status!: string;
  @ApiPropertyOptional() reject_reason?: string;
  @ApiProperty() message!: string;
}
