import { ApiProperty } from '@nestjs/swagger';

export class RestockItemDto {
  @ApiProperty({ example: 'c5c950d3-be77-4910-8188-397c8558e6a0' })
  item_id!: string;

  @ApiProperty({ example: 12 })
  quantity_added!: number;
}
