import { ApiProperty } from '@nestjs/swagger';

export class ProcessPaymentDto {
  @ApiProperty({ example: 'cash', description: 'cash | card | gcash' })
  payment_method!: string;

  @ApiProperty({ example: 500.0 })
  amount_tendered!: number;

  @ApiProperty({ example: true, description: 'Must be explicitly true — this action is rejected otherwise.' })
  confirmed!: boolean;
}
