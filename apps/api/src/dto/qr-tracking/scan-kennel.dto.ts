import { ApiProperty } from '@nestjs/swagger';

export class ScanKennelDto {
  @ApiProperty({ example: 'kennel-uuid-1234' })
  kennel_id!: string;
}
