import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class UpdateProductDto {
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
