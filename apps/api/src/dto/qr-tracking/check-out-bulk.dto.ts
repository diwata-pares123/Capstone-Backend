import { ApiProperty } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsString } from 'class-validator';

export class CheckOutBulkDto {
  @ApiProperty({ example: ['kennel-uuid-1', 'kennel-uuid-2'], type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  kennel_ids!: string[];
}
