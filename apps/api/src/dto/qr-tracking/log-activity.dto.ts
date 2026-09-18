import { ApiProperty } from '@nestjs/swagger';

export class LogActivityDto {
  @ApiProperty({ example: 'req-uuid-5555' })
  service_request_id!: string;

  @ApiProperty({ example: 'pet-uuid-8888' })
  pet_id!: string;

  @ApiProperty({ example: 'kennel-uuid-1234' })
  kennel_id!: string;

  @ApiProperty({ example: 'Fed' })
  activity_type!: string;

  @ApiProperty({ example: 'Ate full bowl', required: false })
  notes?: string;
}
