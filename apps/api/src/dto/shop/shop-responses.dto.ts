import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Documentation-only response shapes — see qr-tracking-responses.dto.ts for
// why these exist and why they're safe. Field lists taken from
// apps/inventory-service/src/inventory-service.service.ts. ProductRecordDto
// only includes fields directly referenced in that file's query/business
// logic (select('*') returns more columns than are read there) — verify
// against a live response before trusting it as exhaustive.

export class ProductRecordDto {
  @ApiProperty() item_id!: string;
  @ApiProperty() name!: string;
  @ApiPropertyOptional() type?: string;
  @ApiProperty() price!: number;
  @ApiProperty() stock_quantity!: number;
  @ApiPropertyOptional() low_stock_threshold?: number;
  @ApiPropertyOptional() barcode_id?: string;
  @ApiProperty() is_active!: boolean;
  @ApiPropertyOptional() created_at?: string;
  @ApiPropertyOptional() updated_at?: string;
  @ApiPropertyOptional({ type: [String] }) image_urls?: string[];
  @ApiPropertyOptional() is_new?: boolean;
  @ApiPropertyOptional() is_sale?: boolean;
  @ApiPropertyOptional({ type: Number, nullable: true }) sale_price?:
    | number
    | null;
}

export class ShopPaginationMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() page_size!: number;
  @ApiProperty() total!: number;
  @ApiProperty() total_pages!: number;
}

export class GetShopProductsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [ProductRecordDto] }) data!: ProductRecordDto[];
  @ApiProperty({ type: ShopPaginationMetaDto })
  pagination!: ShopPaginationMetaDto;
}

export class WishlistEntryDto {
  @ApiProperty() wishlist_id!: string;
  @ApiProperty() added_at!: string;
  @ApiPropertyOptional({ type: ProductRecordDto, nullable: true })
  product?: ProductRecordDto | null;
}

export class GetWishlistResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [WishlistEntryDto] }) data!: WishlistEntryDto[];
}

export class AddToWishlistResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional() wishlist_id?: string;
  @ApiProperty() message!: string;
}

export class SimpleMessageResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
}

export class CartLineDto {
  @ApiProperty() cart_item_id!: string;
  @ApiProperty() item_id!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty() unit_price!: number;
  @ApiProperty() line_total!: number;
  @ApiPropertyOptional({ type: ProductRecordDto, nullable: true })
  product?: ProductRecordDto | null;
}

export class GetCartResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [CartLineDto] }) data!: CartLineDto[];
  @ApiProperty() subtotal!: number;
}

export class CheckoutResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() order_id!: string;
  @ApiProperty({ example: 'pending' }) status!: string;
  @ApiProperty() subtotal!: number;
  @ApiProperty() delivery_fee!: number;
  @ApiProperty() total!: number;
  @ApiProperty() message!: string;
}

export class OrderItemLineDto {
  @ApiProperty() order_id!: string;
  @ApiProperty() item_id!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty() unit_price!: number;
  @ApiProperty() subtotal!: number;
  @ApiPropertyOptional({ type: ProductRecordDto, nullable: true })
  product?: ProductRecordDto | null;
}

export class OrderRecordDto {
  @ApiProperty() order_id!: string;
  @ApiProperty() user_id!: string;
  @ApiProperty() delivery_method!: string;
  @ApiProperty() delivery_fee!: number;
  @ApiProperty() subtotal!: number;
  @ApiProperty() total!: number;
  @ApiProperty() status!: string;
  @ApiPropertyOptional() created_at?: string;
  @ApiPropertyOptional() updated_at?: string;
  @ApiProperty({ type: [OrderItemLineDto] }) items!: OrderItemLineDto[];
}

export class GetMyOrdersResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [OrderRecordDto] }) data!: OrderRecordDto[];
  @ApiProperty({ type: ShopPaginationMetaDto })
  pagination!: ShopPaginationMetaDto;
}

export class UpdateOrderStatusResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() order_id!: string;
  @ApiProperty() status!: string;
  @ApiProperty() message!: string;
}

export class CancelMyOrderResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() order_id!: string;
  @ApiProperty({ example: 'cancelled' }) status!: string;
  @ApiProperty() message!: string;
}

export class CustomerListEntryDto {
  @ApiProperty() user_id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty() total_orders!: number;
  @ApiProperty() total_spent!: number;
}

export class GetCustomerListResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [CustomerListEntryDto] }) data!: CustomerListEntryDto[];
  @ApiProperty({ type: ShopPaginationMetaDto })
  pagination!: ShopPaginationMetaDto;
}

export class CustomerOwnerDto {
  @ApiProperty() user_id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
}

export class MostOrderedItemDto {
  @ApiProperty() item_id!: string;
  @ApiProperty() item_name!: string;
  @ApiProperty() total_quantity!: number;
  @ApiProperty() times_ordered!: number;
}

export class GetCustomerPurchaseSummaryResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: CustomerOwnerDto }) owner!: CustomerOwnerDto;
  @ApiProperty() total_orders!: number;
  @ApiProperty() total_spent!: number;
  @ApiProperty() average_order_value!: number;
  @ApiPropertyOptional({ type: String, nullable: true }) first_order_date?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  most_recent_order_date?: string | null;
  @ApiProperty({ type: [MostOrderedItemDto] })
  most_ordered_items!: MostOrderedItemDto[];
}

export class CustomerPurchasePatternEntryDto {
  @ApiProperty({ type: CustomerOwnerDto }) owner!: CustomerOwnerDto;
  @ApiProperty() total_orders!: number;
  @ApiProperty() total_spent!: number;
  @ApiProperty({ type: [MostOrderedItemDto] })
  most_ordered_items!: MostOrderedItemDto[];
}

export class GetCustomerPurchasePatternsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [CustomerPurchasePatternEntryDto] })
  data!: CustomerPurchasePatternEntryDto[];
}
