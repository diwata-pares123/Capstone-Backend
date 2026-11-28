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

  // GAP FIX: replaces the old frontend-only PIN — see register-product.dto.ts.
  @ApiProperty({
    example: 'MyAccountPassword123!',
    description:
      "The caller's own account password, re-verified before this mutation runs.",
  })
  @IsString()
  @IsNotEmpty()
  confirm_password!: string;
}
