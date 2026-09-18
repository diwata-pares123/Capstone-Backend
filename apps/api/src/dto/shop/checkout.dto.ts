import { ApiProperty } from '@nestjs/swagger';

export class CheckoutDto {
  @ApiProperty({ example: 'pickup', description: 'pickup | delivery' })
  delivery_method!: string;
}
