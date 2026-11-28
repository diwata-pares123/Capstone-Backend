import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ReassignKennelDto {
  @ApiProperty({ example: 'kennel-uuid-1234' })
  @IsString()
  @IsNotEmpty()
  from_kennel_id!: string;

  @ApiProperty({ example: 'kennel-uuid-5678' })
  @IsString()
  @IsNotEmpty()
  to_kennel_id!: string;
}
