import { ApiProperty } from '@nestjs/swagger';

export class WishlistItemDto {
  @ApiProperty({ example: 'c5c950d3-be77-4910-8188-397c8558e6a0' })
  item_id!: string;
}
