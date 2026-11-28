import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString } from 'class-validator';

export class MarkNotificationsReadDto {
  @ApiPropertyOptional({
    type: [String],
    description:
      'Specific notification IDs to mark read. Omit to mark every one of your current notifications as read.',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  notification_ids?: string[];
}
