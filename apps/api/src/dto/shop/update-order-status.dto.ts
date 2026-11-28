import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class UpdateOrderStatusDto {
  @ApiProperty({
    example: 'shipped',
    description: 'pending | shipped | completed | cancelled',
  })
  @IsString()
  @IsNotEmpty()
  status!: string;
}
