import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordDto {
  @ApiProperty({ example: 'OldPassword123!' })
  current_password!: string;

  @ApiProperty({ example: 'NewPassword456!' })
  new_password!: string;
}
