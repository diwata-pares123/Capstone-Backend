import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { ConfirmActionDto } from '../shared/confirm-action.dto';

export class ReviewPromotionDto extends ConfirmActionDto {
  @ApiProperty({ example: 'approved', enum: ['approved', 'rejected'] })
  @IsIn(['approved', 'rejected'])
  decision!: 'approved' | 'rejected';

  @ApiPropertyOptional({
    example: 'Pricing conflicts with the current grooming promo.',
    description: 'Only stored when decision is "rejected".',
  })
  @IsOptional()
  @IsString()
  reason?: string;
}
