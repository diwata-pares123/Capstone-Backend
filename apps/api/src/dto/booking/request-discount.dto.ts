import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsNotEmpty, IsString, Max, Min } from 'class-validator';

// Deliberately no "amount" field — the FE's own "Booking Total" input is
// free-text today with nothing real behind it. The real amount is always
// resolved server-side from the booking's own total_price, same pattern as
// payment-proof amounts and the reservation fee earlier this session.
export class RequestDiscountDto {
  @ApiProperty({
    example: 10,
    description:
      'Discount percentage, 1-100. No server-side cap beyond that — Business Owner approval is the real control.',
  })
  @IsNumber()
  @Min(1)
  @Max(100)
  percent!: number;

  @ApiProperty({ example: 'Loyal client — 10th grooming visit' })
  @IsString()
  @IsNotEmpty()
  reason!: string;
}
