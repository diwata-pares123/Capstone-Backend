import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class FoodSupplyDto {
  @ApiPropertyOptional({ example: 'Royal Canin Adult' })
  @IsOptional()
  @IsString()
  food_name?: string;

  @ApiProperty({ example: 1200 })
  @IsNumber()
  @Min(0)
  food_left_grams!: number;

  @ApiPropertyOptional({
    example: 300,
    description:
      'Used to project days remaining and trigger the low-food alert.',
  })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  grams_per_day?: number;
}
