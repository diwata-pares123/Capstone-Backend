import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class RefreshTokenDto {
  @ApiProperty({
    example: 'v1.Mp...',
    description:
      'The refresh_token returned alongside access_token by /auth/login',
  })
  @IsString()
  @IsNotEmpty()
  refresh_token!: string;
}
