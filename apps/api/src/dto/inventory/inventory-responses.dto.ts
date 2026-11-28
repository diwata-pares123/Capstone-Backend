import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProductRecordDto } from '../shop/shop-responses.dto';

// Replaces FrontdeskInventoryPage.jsx's local-only purchaseRequest/
// deliverySlip state — see db/13_front_desk_purchase_delivery.sql.
export class PurchaseRequestRecordDto {
  @ApiProperty() request_id!: string;
  @ApiProperty() item_id!: string;
  @ApiProperty() quantity_requested!: number;
  @ApiProperty() requested_by!: string;
  @ApiProperty() date_requested!: string;
  @ApiProperty({ enum: ['Pending', 'Fulfilled'] }) status!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) notes?: string | null;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class DeliverySlipRecordDto {
  @ApiProperty() delivery_id!: string;
  @ApiProperty() item_id!: string;
  @ApiProperty() quantity_received!: number;
  @ApiProperty() supplier!: string;
  @ApiProperty() received_by!: string;
  @ApiProperty() date_delivered!: string;
  @ApiProperty({ enum: ['Pending', 'Partial', 'Received'] }) status!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) notes?: string | null;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

// Staff-only catalog record — extends the public ProductRecordDto with
// the two fields GET /inventory (staff) includes inline that
// GET /shop/products (public) deliberately never does.
export class InventoryRecordDto extends ProductRecordDto {
  @ApiPropertyOptional({ type: PurchaseRequestRecordDto, nullable: true })
  purchase_request?: PurchaseRequestRecordDto | null;
  @ApiPropertyOptional({ type: DeliverySlipRecordDto, nullable: true })
  delivery_slip?: DeliverySlipRecordDto | null;
}

// Documentation-only response shapes — see qr-tracking-responses.dto.ts for
// why these exist and why they're safe. Field lists taken from
// apps/inventory-service/src/inventory-service.service.ts. ProductRecordDto
// is reused from shop-responses.dto.ts — same inventory.inventory table.

export class InventoryPaginationMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() page_size!: number;
  @ApiProperty() total!: number;
  @ApiProperty() total_pages!: number;
}

export class GetCatalogResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [InventoryRecordDto] }) data!: InventoryRecordDto[];
  @ApiProperty({ type: InventoryPaginationMetaDto })
  pagination!: InventoryPaginationMetaDto;
}

export class RegisterProductResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() item_id!: string;
  @ApiProperty() message!: string;
}

export class UpdateProductResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: ProductRecordDto }) data!: ProductRecordDto;
  @ApiProperty() message!: string;
}

export class RestockItemResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() transaction_id!: string;
  @ApiProperty() new_stock_quantity!: number;
  @ApiProperty() message!: string;
}

export class SetItemActiveResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() item_id!: string;
  @ApiProperty() is_active!: boolean;
  @ApiProperty() message!: string;
}

export class LowStockAlertDto {
  @ApiProperty() item_id!: string;
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional() type?: string;
  @ApiPropertyOptional() stock_quantity?: number;
  @ApiPropertyOptional() low_stock_threshold?: number;
  @ApiPropertyOptional() deficit?: number;
}

export class GetLowStockResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [LowStockAlertDto] }) data!: LowStockAlertDto[];
}

export class DeductionReportLineDto {
  @ApiProperty() item_name!: string;
  @ApiPropertyOptional() item_category?: string;
  @ApiProperty() total_quantity_consumed!: number;
  @ApiProperty() total_revenue_generated!: number;
}

export class GetDeductionReportResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ example: '2026-08' }) period!: string;
  @ApiProperty() total_unique_items_used!: number;
  @ApiProperty({ type: [DeductionReportLineDto] })
  data!: DeductionReportLineDto[];
}

export class ServiceSupplyMappingDto {
  @ApiProperty() mapping_id!: string;
  @ApiProperty() service_type!: string;
  @ApiProperty() item_id!: string;
  @ApiProperty() item_name!: string;
  @ApiProperty() uses_per_item!: number;
}

export class GetServiceSuppliesResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [ServiceSupplyMappingDto] })
  data!: ServiceSupplyMappingDto[];
}

export class CreateServiceSupplyResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() mapping_id!: string;
  @ApiProperty() message!: string;
}

export class InventorySimpleMessageResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
}

export class ProjectedShortageEntryDto {
  @ApiProperty() item_id!: string;
  @ApiProperty() item_name!: string;
  @ApiProperty() service_type!: string;
  @ApiProperty() current_stock!: number;
  @ApiProperty() upcoming_bookings!: number;
  @ApiProperty() uses_per_item!: number;
  @ApiProperty() projected_consumption!: number;
  @ApiProperty() projected_remaining_stock!: number;
  @ApiProperty() at_risk!: boolean;
}

export class GetProjectedShortagesResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() lookahead_days!: number;
  @ApiProperty({ type: [ProjectedShortageEntryDto] })
  data!: ProjectedShortageEntryDto[];
}

export class GetPurchaseRequestResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: PurchaseRequestRecordDto, nullable: true })
  data?: PurchaseRequestRecordDto | null;
}

export class SavePurchaseRequestResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: PurchaseRequestRecordDto })
  data!: PurchaseRequestRecordDto;
  @ApiProperty({
    description:
      'True if this created a new request rather than revising an existing one — used server-side to decide whether to notify Manager/Business Owner.',
  })
  created!: boolean;
}

export class GetDeliverySlipResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: DeliverySlipRecordDto, nullable: true })
  data?: DeliverySlipRecordDto | null;
}

export class SaveDeliverySlipResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: DeliverySlipRecordDto }) data!: DeliverySlipRecordDto;
  @ApiPropertyOptional({
    type: PurchaseRequestRecordDto,
    nullable: true,
    description:
      "Present only if this save moved status to 'Received' and auto-fulfilled a matching open purchase request on the same item.",
  })
  fulfilled_request?: PurchaseRequestRecordDto | null;
}
