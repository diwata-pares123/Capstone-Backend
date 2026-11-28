import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class BusinessSettingsRecordDto {
  @ApiProperty() business_id!: string;
  @ApiProperty() business_name!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) address?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) contact_number?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) email?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) opening_time?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) closing_time?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) days_open?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) tax_id?: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) tax_rate_percent?:
    | number
    | null;
  @ApiProperty() updated_at!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) updated_by?:
    | string
    | null;
}

export class GetBusinessSettingsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: BusinessSettingsRecordDto, nullable: true })
  data?: BusinessSettingsRecordDto | null;
}

export class UpdateBusinessSettingsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: BusinessSettingsRecordDto })
  data!: BusinessSettingsRecordDto;
}
