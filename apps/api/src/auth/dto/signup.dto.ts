import { ApiProperty } from '@nestjs/swagger';

export class SignUpDto {
  @ApiProperty({ example: 'petowner@example.com' })
  email!: string;

  @ApiProperty({ example: 'StrongPassword123!' })
  password!: string;

  @ApiProperty({ example: 'Juan Dela Cruz' })
  name!: string;

  @ApiProperty({ example: 4, description: '1=Business Owner, 2=Front Desk, 3=Attendant/Groomer, 4=Pet Owner' })
  role_id!: number;

  @ApiProperty({ example: '09171234567', required: false })
  contact_number?: string;

  @ApiProperty({ example: '123 Sampaguita St, Quezon City', required: false })
  address?: string;
}
