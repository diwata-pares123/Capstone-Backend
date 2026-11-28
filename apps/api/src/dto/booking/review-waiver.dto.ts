import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { ConfirmActionDto } from '../shared/confirm-action.dto';

export class ReviewWaiverDto extends ConfirmActionDto {
  @ApiProperty({ example: 'verified', enum: ['verified', 'rejected'] })
  @IsIn(['verified', 'rejected'])
  decision!: 'verified' | 'rejected';

  @ApiPropertyOptional({
    example: 'Signature illegible — please re-upload.',
    description: 'Required when decision is "rejected".',
  })
  @IsOptional()
  @IsString()
  reject_reason?: string;
}
