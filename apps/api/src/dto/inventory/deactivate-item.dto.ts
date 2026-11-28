import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class DeactivateItemDto {
  // Same password-confirm convention already used by register/restock —
  // this is just as consequential a write on the same resource.
  @ApiProperty({
    example: 'MyAccountPassword123!',
    description:
      "The caller's own account password, re-verified before this mutation runs.",
  })
  @IsString()
  @IsNotEmpty()
  confirm_password!: string;
}
