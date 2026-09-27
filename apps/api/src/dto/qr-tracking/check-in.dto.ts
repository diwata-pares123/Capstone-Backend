import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class CheckInDto {
  @ApiProperty({ example: 'PET-QR-88888888-2026' })
  @IsString()
  @IsNotEmpty()
  qr_string!: string;

  @ApiProperty({ example: '77777777-7777-7777-7777-777777777777' })
  @IsString()
  @IsNotEmpty()
  service_request_id!: string;
}
