import { ApiProperty } from '@nestjs/swagger';

export class CheckInDto {
  @ApiProperty({ example: 'PET-QR-88888888-2026' })
  qr_string!: string;

  @ApiProperty({ example: '77777777-7777-7777-7777-777777777777' })
  service_request_id!: string;
}
