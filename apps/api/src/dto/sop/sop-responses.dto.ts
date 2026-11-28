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
