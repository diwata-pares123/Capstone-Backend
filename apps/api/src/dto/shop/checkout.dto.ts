import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CheckoutDto {
  @ApiProperty({ example: 'pickup', description: 'pickup | delivery' })
  @IsString()
  @IsNotEmpty()
  delivery_method!: string;

  // Optional here on purpose — see confirm-action.dto.ts for why: the
  // CONFIRMATION_REQUIRED rejection must still come from ConfirmationGuard,
  // not from ValidationPipe rejecting a missing field first.
  @ApiProperty({ example: true, description: 'Must be explicitly true — this action is rejected otherwise.', required: false })
  @IsOptional()
  @IsBoolean()
  confirmed?: boolean;
}
