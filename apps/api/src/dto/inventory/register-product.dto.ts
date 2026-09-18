import { ApiProperty } from '@nestjs/swagger';

export class RegisterProductDto {
  @ApiProperty({ example: '8901234567890' })
  barcode!: string;

  @ApiProperty({ example: 'Premium Dog Shampoo 500ml' })
  item_name!: string;

  @ApiProperty({ example: 'consumables' })
  category!: string;

  @ApiProperty({ example: 24 })
  stock_quantity!: number;

  @ApiProperty({ example: 5, required: false })
  reorder_level?: number;

  @ApiProperty({ example: 450.0 })
  unit_price!: number;
}
