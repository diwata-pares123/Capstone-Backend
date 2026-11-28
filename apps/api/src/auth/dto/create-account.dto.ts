import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

// Staff-only account creation (POST /auth/accounts) — the one place a
// caller may actually choose role_id, unlike public signup which is now
// locked to Pet Owner. Gated to Business Owner and Manager in the
// controller; Manager additionally cannot create role_id 1 (Business
// Owner) accounts — enforced in auth.service.ts, not just hidden in the
// frontend's MANAGEABLE_ROLES list.
export class CreateAccountDto {
  @ApiProperty({ example: 'newstaff@pawsitive.com' })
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

  @ApiProperty({
    example: 2,
    description:
      '1=Business Owner, 2=Front Desk, 3=Attendant/Groomer, 4=Pet Owner, 5=Manager',
  })
  @IsIn([1, 2, 3, 4, 5])
  role_id!: number;

  @ApiPropertyOptional({ example: '09171234567' })
  @IsOptional()
  @IsString()
  contact_number?: string;

  @ApiPropertyOptional({ example: '123 Sampaguita St, Quezon City' })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({
    example: 'groomer',
    description:
      "Only meaningful when role_id is 3 — 'attendant' or 'groomer'.",
  })
  @IsOptional()
  @IsString()
  specialization?: string;
}
