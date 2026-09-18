import { ApiProperty } from '@nestjs/swagger';

export class UpdateOrderStatusDto {
  @ApiProperty({ example: 'shipped', description: 'pending | shipped | completed | cancelled' })
  status!: string;
}
