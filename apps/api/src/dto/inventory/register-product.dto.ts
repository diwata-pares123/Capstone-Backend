import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';

export class RegisterProductDto {
  @ApiProperty({ example: '8901234567890' })
  @IsString()
  @IsNotEmpty()
  barcode!: string;

  @ApiProperty({ example: 'Premium Dog Shampoo 500ml' })
  @IsString()
  @IsNotEmpty()
  item_name!: string;

  @ApiProperty({ example: 'consumables' })
  @IsString()
  @IsNotEmpty()
  category!: string;

  @ApiProperty({ example: 24 })
  @IsNumber()
  stock_quantity!: number;

  @ApiProperty({ example: 5, required: false })
  @IsOptional()
  @IsNumber()
  reorder_level?: number;

  @ApiProperty({ example: 450.0 })
  @IsNumber()
  unit_price!: number;

  // GAP FIX: replaces the old frontend-only PIN. The logged-in user's own
  // account password, checked server-side against their own email before
  // the mutation runs — wrong password rejects with 401, same pattern as
  // auth.service.ts's changePassword.
  @ApiProperty({
    example: 'MyAccountPassword123!',
    description:
      "The caller's own account password, re-verified before this mutation runs.",
  })
  @IsString()
  @IsNotEmpty()
  confirm_password!: string;
}
