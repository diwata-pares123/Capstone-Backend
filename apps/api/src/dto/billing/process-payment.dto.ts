import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class ProcessPaymentDto {
  @ApiProperty({ example: 'cash', description: 'cash | card | gcash' })
  @IsString()
  @IsNotEmpty()
  payment_method!: string;

  @ApiProperty({ example: 500.0 })
  @IsNumber()
  amount_tendered!: number;

  // Optional here on purpose — see confirm-action.dto.ts for why: the
  // CONFIRMATION_REQUIRED rejection must still come from ConfirmationGuard,
  // not from ValidationPipe rejecting a missing field first.
  @ApiProperty({
    example: true,
    description: 'Must be explicitly true — this action is rejected otherwise.',
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  confirmed?: boolean;
}
