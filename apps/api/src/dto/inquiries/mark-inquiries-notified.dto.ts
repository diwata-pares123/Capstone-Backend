import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsString } from 'class-validator';

export class MarkInquiriesNotifiedDto {
  @ApiProperty({ example: ['inquiry-uuid-1', 'inquiry-uuid-2'] })
  @IsArray()
  @IsString({ each: true })
  inquiry_ids!: string[];
}
