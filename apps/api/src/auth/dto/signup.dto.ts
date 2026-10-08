import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsInt, IsNotEmpty, IsOptional, IsString } from 'class-validator';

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

  @ApiProperty({ example: 4, description: '1=Business Owner, 2=Front Desk, 3=Attendant/Groomer, 4=Pet Owner, 5=Manager (operational role: facility care, belongings reads, inventory/staff per the frontend Manager view — not the executive dashboard, which stays Business-Owner-only)' })
  @IsInt()
  role_id!: number;

  @ApiProperty({ example: '09171234567', required: false })
  @IsOptional()
  @IsString()
  contact_number?: string;

  @ApiProperty({ example: '123 Sampaguita St, Quezon City', required: false })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiProperty({
    example: 'groomer',
    description: "Only meaningful when role_id is 3 (Attendant/Groomer) — 'attendant' or 'groomer'. Drives auto-balanced booking assignment.",
    required: false,
  })
  @IsOptional()
  @IsString()
  specialization?: string;
}
