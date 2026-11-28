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
  @ApiProperty({
    example: 'pending',
    description:
      "'pending' | 'approved' | 'rejected'. A Business Owner's own save is auto-approved; a Manager's save (create or edit) always starts 'pending'.",
  })
  approval_status!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: "Set only when approval_status is 'rejected'.",
  })
  review_reason?: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'user_id of whoever approved/rejected it (or auto-approved it, for a Business Owner save). Resolve to a name via GET /auth/accounts, same as booking discount review.',
  })
  decided_by?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) decided_at?:
    | string
    | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: "Set when a Manager save puts it into 'pending'.",
  })
  submitted_at?: string | null;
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

export class ReviewPromotionResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: PromotionRecordDto }) data!: PromotionRecordDto;
}
