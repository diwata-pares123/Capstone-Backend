import { ApiProperty } from '@nestjs/swagger';

export class CheckoutDto {
  @ApiProperty({ example: 'pickup', description: 'pickup | delivery' })
  delivery_method!: string;

  @ApiProperty({ example: true, description: 'Must be explicitly true — this action is rejected otherwise.' })
  confirmed!: boolean;
}
