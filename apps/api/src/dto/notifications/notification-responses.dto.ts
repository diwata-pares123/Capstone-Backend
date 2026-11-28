import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class NotificationRecordDto {
  @ApiProperty() notification_id!: string;
  @ApiProperty() audience!: string;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) link?: string | null;
  @ApiProperty() read!: boolean;
  @ApiProperty() created_at!: string;
}

export class ListNotificationsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [NotificationRecordDto] })
  data!: NotificationRecordDto[];
}

export class MarkNotificationsReadResponseDto {
  @ApiProperty() success!: boolean;
}
