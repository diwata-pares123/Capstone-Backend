import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class FeedingInstructionsDto {
  @ApiPropertyOptional({ example: 'Royal Canin Adult' })
  @IsOptional()
  @IsString()
  food_name?: string;

  @ApiPropertyOptional({ example: 150 })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  grams_per_meal?: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(1)
  meals_per_day?: number;
}
