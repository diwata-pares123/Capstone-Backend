import { ApiProperty } from '@nestjs/swagger';

// Documentation-only response shape — see qr-tracking-responses.dto.ts for
// why this exists and why it's safe. This one is composed directly in
// pos.controller.ts from inventory-service's deductInventory() and
// billing-service's appendToBill(), not passed through — shape confirmed
// from the controller's own return statement.

export class PosScanBillingDto {
  @ApiProperty() bill_item_id!: string;
  @ApiProperty() amount_added!: number;
  @ApiProperty() message!: string;
}

export class PosScanResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() item_name!: string;
  @ApiProperty() deducted_quantity!: number;
  @ApiProperty() remaining_stock!: number;
  @ApiProperty({ type: PosScanBillingDto }) billing!: PosScanBillingDto;
}
