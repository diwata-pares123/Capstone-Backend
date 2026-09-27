import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class UpdateStatusDto {
  @ApiProperty({ example: 'req-uuid-5555' })
  @IsString()
  @IsNotEmpty()
  service_request_id!: string;

  @ApiProperty({ example: 'Under Care' })
  @IsString()
  @IsNotEmpty()
  new_status!: string;
}
