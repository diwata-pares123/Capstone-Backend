import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PromotionRecordDto {
  @ApiProperty() promotion_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) image?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) alt?: string | null;
  @ApiProperty() heading!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) text?: string | null;
  @ApiProperty() btnText!: string;
  @ApiProperty({ type: [String] }) services!: string[];
  @ApiProperty() requiresAuth!: boolean;
  @ApiProperty() is_active!: boolean;
  @ApiProperty() created_by!: string;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class ListPromotionsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [PromotionRecordDto] }) data!: PromotionRecordDto[];
}

export class SavePromotionResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: PromotionRecordDto }) data!: PromotionRecordDto;
}

export class DeletePromotionResponseDto {
  @ApiProperty() success!: boolean;
}

export class ArchivePromotionResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ example: 'Promotion archived.' }) message!: string;
  @ApiProperty({ type: PromotionRecordDto }) data!: PromotionRecordDto;
}
