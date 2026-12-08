import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class UpdateProductDto {
  // GAP FIX: this endpoint never re-verified the caller's own password,
  // unlike registerProduct/restockItem — same pattern as those two now.
  @ApiProperty({
    example: 'MyAccountPassword123!',
    description:
      "The caller's own account password, re-verified before this mutation runs.",
  })
  @IsString()
  @IsNotEmpty()
  confirm_password!: string;

  // GAP FIX: editing an existing barcode was never possible through this
  // endpoint at all (no field for it) -- a barcode is a lookup key, same
  // industry-standard treatment as a SKU in Shopify/Square/Lightspeed, so
  // it's editable like any other field. Mapped to the real barcode_id
  // column in updateProduct below, same as registerProduct's own mapping.
  @ApiProperty({ example: '8901234567891', required: false })
  @IsOptional()
  @IsString()
  barcode?: string;

  @ApiProperty({ example: 'Premium Dog Shampoo 500ml', required: false })
  @IsOptional()
  @IsString()
  item_name?: string;

  @ApiProperty({ example: 'consumables', required: false })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiProperty({ example: 450.0, required: false })
  @IsOptional()
  @IsNumber()
  price?: number;

  @ApiProperty({ example: 24, required: false })
  @IsOptional()
  @IsNumber()
  stock_quantity?: number;

  @ApiProperty({ example: 5, required: false })
  @IsOptional()
  @IsNumber()
  reorder_level?: number;

  @ApiProperty({
    example: ['https://.../shampoo1.png'],
    required: false,
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  image_urls?: string[];

  @ApiProperty({ example: true, required: false })
  @IsOptional()
  @IsBoolean()
  is_new?: boolean;

  @ApiProperty({ example: true, required: false })
  @IsOptional()
  @IsBoolean()
  is_sale?: boolean;

  @ApiProperty({ example: 399.0, required: false })
  @IsOptional()
  @IsNumber()
  sale_price?: number;
}
