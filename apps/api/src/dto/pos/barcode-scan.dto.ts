import { ApiProperty } from '@nestjs/swagger';

export class BarcodeScanDto {
  @ApiProperty({ example: '8901234567890' })
  barcode!: string;

  @ApiProperty({ example: 'req-uuid-5555' })
  service_request_id!: string;

  @ApiProperty({ example: 1 })
  quantity_used!: number;
}
