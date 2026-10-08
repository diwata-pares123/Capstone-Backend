import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

// GAP FIX (security): this used to accept an arbitrary role_id with no
// validation at all — @IsInt() only, no @IsIn — so any unauthenticated
// caller could POST here with role_id: 1 and get a Business Owner
// account. Public signup is now Pet Owner only; role_id is hardcoded to 4
// server-side in auth.service.ts and is no longer accepted from the
// client at all. Staff accounts (any role_id) are created through the new
// POST /auth/accounts, gated to Business Owner and Manager — see
// create-account.dto.ts.
export class SignUpDto {
  @ApiProperty({ example: 'petowner@example.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'StrongPassword123!' })
  @IsString()
  @IsNotEmpty()
  password!: string;

  @ApiProperty({ example: 'Juan Dela Cruz' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: '09171234567', required: false })
  @IsOptional()
  @IsString()
  contact_number?: string;

  @ApiProperty({ example: '123 Sampaguita St, Quezon City', required: false })
  @IsOptional()
  @IsString()
  address?: string;
}
