import { ApiProperty } from '@nestjs/swagger';

export class UpdateStatusDto {
  @ApiProperty({ example: 'req-uuid-5555' })
  service_request_id!: string;

  @ApiProperty({ example: 'Under Care' })
  new_status!: string;
}
