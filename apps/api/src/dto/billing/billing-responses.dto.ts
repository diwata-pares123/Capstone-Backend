import { ApiProperty } from '@nestjs/swagger';

// Documentation-only response shapes — see qr-tracking-responses.dto.ts for
// why these exist and why they're safe. Field lists taken from
// apps/billing-service/src/billing-service.service.ts.

export class BillLineItemDto {
  @ApiProperty({ example: 'Item ID: <uuid> (2x)' }) description!: string;
  @ApiProperty() amount!: number;
}

export class CompileBillResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() service_request_id!: string;
  @ApiProperty() pet_name!: string;
  @ApiProperty({ type: [BillLineItemDto] }) line_items!: BillLineItemDto[];
  @ApiProperty() total_amount!: number;
  @ApiProperty({ description: "Already covered by an approved manual payment proof for this booking, if any — 0 otherwise." })
  amount_prepaid!: number;
  @ApiProperty({ description: 'What Front Desk should actually collect at pickup: total_amount minus amount_prepaid.' })
  balance_due!: number;
  @ApiProperty() status!: string;
}

export class ProcessPaymentResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() invoice_id!: string;
  @ApiProperty({ example: 'Paid' }) payment_status!: string;
  @ApiProperty({ example: 'Closed' }) itil_status!: string;
  @ApiProperty() message!: string;
}
