import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsString } from 'class-validator';

export class RestockItemDto {
  @ApiProperty({ example: 'c5c950d3-be77-4910-8188-397c8558e6a0' })
  @IsString()
  @IsNotEmpty()
  item_id!: string;

  @ApiProperty({ example: 12 })
  @IsNumber()
  quantity_added!: number;
}
