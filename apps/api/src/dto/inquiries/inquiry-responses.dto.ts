import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class InquiryRecordDto {
  @ApiProperty() inquiry_id!: string;
  @ApiPropertyOptional() owner_id?: string;
  @ApiProperty() name!: string;
  @ApiPropertyOptional() email?: string;
  @ApiProperty() text!: string;
  @ApiProperty() status!: string;
  @ApiPropertyOptional() reply?: string;
  @ApiPropertyOptional() answered_by?: string;
  @ApiPropertyOptional() answered_at?: string;
  @ApiProperty() client_notified!: boolean;
  @ApiProperty() source!: string;
  @ApiProperty() created_at!: string;
}

export class CreateInquiryResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: InquiryRecordDto }) data!: InquiryRecordDto;
  @ApiProperty() message!: string;
}

export class ListInquiriesResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [InquiryRecordDto] }) data!: InquiryRecordDto[];
}
