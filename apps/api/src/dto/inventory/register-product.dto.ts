import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';

export class RegisterProductDto {
  @ApiProperty({ example: '8901234567890' })
  @IsString()
  @IsNotEmpty()
  barcode!: string;

  @ApiProperty({ example: 'Premium Dog Shampoo 500ml' })
  @IsString()
  @IsNotEmpty()
  item_name!: string;

  @ApiProperty({ example: 'consumables' })
  @IsString()
  @IsNotEmpty()
  category!: string;

  @ApiProperty({ example: 24 })
  @IsNumber()
  stock_quantity!: number;

  @ApiProperty({ example: 5, required: false })
  @IsOptional()
  @IsNumber()
  reorder_level?: number;

  @ApiProperty({ example: 450.0 })
  @IsNumber()
  unit_price!: number;
}
