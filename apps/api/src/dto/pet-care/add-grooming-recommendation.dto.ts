import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class AddGroomingRecommendationDto {
  @ApiProperty({ example: 'Coat is matting fast — recommend a 4-week trim cycle instead of 6.' })
  @IsString()
  @IsNotEmpty()
  text!: string;

  @ApiPropertyOptional({ example: '2027-01-15' })
  @IsOptional()
  @IsString()
  next_visit?: string;
}
