import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SopCompletionRecordDto {
  @ApiProperty() completion_id!: string;
  @ApiProperty() item_id!: string;
  @ApiProperty() completion_date!: string;
  @ApiProperty() completed_by!: string;
  @ApiProperty() completed_at!: string;
}

export class MarkSopCompleteResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: SopCompletionRecordDto })
  data?: SopCompletionRecordDto;
  @ApiProperty() message!: string;
}

export class ListSopCompletionsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [SopCompletionRecordDto] })
  data!: SopCompletionRecordDto[];
}

export class SopItemRecordDto {
  @ApiProperty() item_id!: string;
  @ApiProperty() role!: string;
  @ApiProperty() shift!: string;
  @ApiProperty() text!: string;
  @ApiProperty() sort_order!: number;
  @ApiProperty() is_active!: boolean;
  @ApiProperty() created_at!: string;
  @ApiProperty() updated_at!: string;
}

export class ListSopItemsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [SopItemRecordDto] })
  data!: SopItemRecordDto[];
}

export class SopItemResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: SopItemRecordDto })
  data?: SopItemRecordDto;
  @ApiProperty() message!: string;
}
