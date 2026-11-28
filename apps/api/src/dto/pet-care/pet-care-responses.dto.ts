import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class WeighInRecordDto {
  @ApiProperty() weigh_in_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiProperty() weight_kg!: number;
  @ApiProperty() recorded_by!: string;
  @ApiProperty() recorded_at!: string;
}

export class WeighInResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: WeighInRecordDto, nullable: true })
  data?: WeighInRecordDto | null;
}

export class FeedingInstructionsRecordDto {
  @ApiProperty() instruction_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) food_name?:
    | string
    | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) grams_per_meal?:
    | number
    | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) meals_per_day?:
    | number
    | null;
  @ApiProperty() recorded_by!: string;
  @ApiProperty() recorded_at!: string;
}

export class FeedingInstructionsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: FeedingInstructionsRecordDto, nullable: true })
  data?: FeedingInstructionsRecordDto | null;
}

export class FoodSupplyRecordDto {
  @ApiProperty() supply_id!: string;
  @ApiProperty() pet_id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) food_name?:
    | string
    | null;
  @ApiProperty() food_left_grams!: number;
  @ApiPropertyOptional({ type: Number, nullable: true }) grams_per_day?:
    | number
    | null;
  @ApiProperty() recorded_by!: string;
  @ApiProperty() recorded_at!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) customer_notified_at?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) customer_notified_by?:
    | string
    | null;
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Only on getFoodAlerts.',
  })
  days_left?: number | null;
}

export class FoodSupplyResponseDto {
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({ type: FoodSupplyRecordDto, nullable: true })
  data?: FoodSupplyRecordDto | null;
}

export class ListFoodAlertsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [FoodSupplyRecordDto] }) data!: FoodSupplyRecordDto[];
}
