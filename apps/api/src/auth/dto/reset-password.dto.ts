import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({
    example: 'a1b2c3...',
    description:
      'The raw token from the reset-password email link (query param ?token=).',
  })
  @IsString()
  @IsNotEmpty()
  token!: string;

  @ApiProperty({ example: 'NewPassword456!' })
  @IsString()
  @IsNotEmpty()
  new_password!: string;
}
