import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { ConfirmActionDto } from '../shared/confirm-action.dto';

export class RejectPaymentProofDto extends ConfirmActionDto {
  @ApiPropertyOptional({
    example: 'Screenshot amount does not match the booking total.',
    description:
      'Shown to the Pet Owner so they know what to fix before re-uploading.',
  })
  @IsOptional()
  @IsString()
  reason?: string;
}
