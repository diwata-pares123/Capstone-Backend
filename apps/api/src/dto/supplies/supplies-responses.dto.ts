import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class WaterLogEntryDto {
  @ApiProperty() log_id!: string;
  @ApiProperty() change!: number;
  @ApiPropertyOptional({ type: String, nullable: true }) note?: string | null;
  @ApiProperty({
    description:
      "The logging staff member's display name, resolved server-side.",
  })
  logged_by!: string;
  @ApiProperty() logged_at!: string;
}

export class WaterSupplyDataDto {
  @ApiProperty() current_gallons!: number;
  @ApiProperty() capacity_gallons!: number;
  @ApiProperty() low_stock_threshold!: number;
  @ApiProperty({
    type: [WaterLogEntryDto],
    description: 'Most recent 20 entries, newest first.',
  })
  log!: WaterLogEntryDto[];
}

export class GetWaterSupplyResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: WaterSupplyDataDto }) data!: WaterSupplyDataDto;
}

export class WaterChangeLogEntryDto {
  @ApiProperty() log_id!: string;
  @ApiProperty() change!: number;
  @ApiPropertyOptional({ type: String, nullable: true }) note?: string | null;
  @ApiProperty() logged_at!: string;
}

export class LogWaterChangeDataDto {
  @ApiProperty() current_gallons!: number;
  @ApiProperty({ type: WaterChangeLogEntryDto })
  log_entry!: WaterChangeLogEntryDto;
}

export class LogWaterChangeResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: LogWaterChangeDataDto }) data!: LogWaterChangeDataDto;
}

export class GuestItemRecordDto {
  @ApiProperty() item_id!: string;
  @ApiProperty() name!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) category?:
    | string
    | null;
  @ApiProperty() available!: number;
  @ApiProperty() in_use!: number;
  @ApiProperty() to_clean!: number;
  @ApiProperty() damaged!: number;
  @ApiProperty({ description: 'available + in_use + to_clean + damaged' })
  total!: number;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class ListGuestItemsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [GuestItemRecordDto] }) data!: GuestItemRecordDto[];
}

export class SaveGuestItemResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: GuestItemRecordDto }) data!: GuestItemRecordDto;
}
