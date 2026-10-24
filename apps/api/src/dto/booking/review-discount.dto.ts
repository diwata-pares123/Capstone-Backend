import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { ConfirmActionDto } from '../shared/confirm-action.dto';

export class ReviewDiscountDto extends ConfirmActionDto {
  @ApiProperty({ example: 'approved', enum: ['approved', 'rejected'] })
  @IsIn(['approved', 'rejected'])
  decision!: 'approved' | 'rejected';

  @ApiPropertyOptional({ example: 'Approved for loyal customer.' })
  @IsOptional()
  @IsString()
  note?: string;
}
