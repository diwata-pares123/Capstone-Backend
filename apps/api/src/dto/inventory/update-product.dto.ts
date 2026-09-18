import { ApiProperty } from '@nestjs/swagger';

export class UpdateProductDto {
  @ApiProperty({ example: 'Premium Dog Shampoo 500ml', required: false })
  item_name?: string;

  @ApiProperty({ example: 'consumables', required: false })
  category?: string;

  @ApiProperty({ example: 450.0, required: false })
  price?: number;

  @ApiProperty({ example: 24, required: false })
  stock_quantity?: number;

  @ApiProperty({ example: 5, required: false })
  reorder_level?: number;

  @ApiProperty({ example: ['https://.../shampoo1.png'], required: false, type: [String] })
  image_urls?: string[];

  @ApiProperty({ example: true, required: false })
  is_new?: boolean;

  @ApiProperty({ example: true, required: false })
  is_sale?: boolean;

  @ApiProperty({ example: 399.0, required: false })
  sale_price?: number;
}
