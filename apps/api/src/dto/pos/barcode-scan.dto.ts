import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsString } from 'class-validator';

export class BarcodeScanDto {
  @ApiProperty({ example: '8901234567890' })
  @IsString()
  @IsNotEmpty()
  barcode!: string;

  @ApiProperty({ example: 'req-uuid-5555' })
  @IsString()
  @IsNotEmpty()
  service_request_id!: string;

  @ApiProperty({ example: 1 })
  @IsNumber()
  quantity_used!: number;
}
