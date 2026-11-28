import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateGroomingSupplyDto {
  @ApiProperty({ example: 'consumable', enum: ['consumable', 'equipment'] })
  @IsIn(['consumable', 'equipment'])
  kind!: string;

  @ApiProperty({ example: 'Hypoallergenic Shampoo' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'bottles' })
  @IsString()
  @IsNotEmpty()
  unit!: string;

  @ApiProperty({ example: 6 })
  @IsInt()
  @Min(0)
  stock!: number;

  @ApiPropertyOptional({
    example: 3,
    description: 'Consumables only — ignored for equipment.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  low_stock_threshold?: number;

  @ApiPropertyOptional({
    example: 'Good',
    enum: ['Good', 'Needs Maintenance', 'Damaged'],
    description:
      "Equipment only — defaults to 'Good' if omitted. Ignored for consumables.",
  })
  @IsOptional()
  @IsIn(['Good', 'Needs Maintenance', 'Damaged'])
  condition?: string;
}
