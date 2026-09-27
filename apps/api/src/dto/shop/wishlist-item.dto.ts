import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class WishlistItemDto {
  @ApiProperty({ example: 'c5c950d3-be77-4910-8188-397c8558e6a0' })
  @IsString()
  @IsNotEmpty()
  item_id!: string;
}
