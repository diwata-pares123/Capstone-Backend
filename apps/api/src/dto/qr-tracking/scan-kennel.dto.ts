import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ScanKennelDto {
  @ApiProperty({ example: 'kennel-uuid-1234' })
  @IsString()
  @IsNotEmpty()
  kennel_id!: string;
}
