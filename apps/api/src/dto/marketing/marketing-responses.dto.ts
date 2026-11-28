import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class MarketingEntryRecordDto {
  @ApiProperty() entry_id!: string;
  @ApiProperty() entry_date!: string;
  @ApiProperty() title!: string;
  @ApiProperty() platform!: string;
  @ApiProperty() type!: string;
  @ApiProperty() status!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) notes?: string | null;
  @ApiProperty() created_by!: string;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class ListMarketingCalendarResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [MarketingEntryRecordDto] })
  data!: MarketingEntryRecordDto[];
}

export class SaveMarketingEntryResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: MarketingEntryRecordDto })
  data!: MarketingEntryRecordDto;
}

export class DeleteMarketingEntryResponseDto {
  @ApiProperty() success!: boolean;
}
