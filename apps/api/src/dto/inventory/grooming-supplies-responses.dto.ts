import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class GroomingSupplyRecordDto {
  @ApiProperty() supply_id!: string;
  @ApiProperty({ enum: ['consumable', 'equipment'] }) kind!: string;
  @ApiProperty() name!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() stock!: number;
  @ApiPropertyOptional({ type: Number, nullable: true }) low_stock_threshold?:
    | number
    | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    enum: ['Good', 'Needs Maintenance', 'Damaged'],
  })
  condition?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) restock_requested_at?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) restock_requested_by?:
    | string
    | null;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class ListGroomingSuppliesResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [GroomingSupplyRecordDto] })
  data!: GroomingSupplyRecordDto[];
}

export class GroomingSupplyResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: GroomingSupplyRecordDto })
  data!: GroomingSupplyRecordDto;
}
