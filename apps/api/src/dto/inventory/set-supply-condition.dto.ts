import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export class SetSupplyConditionDto {
  @ApiProperty({
    example: 'Needs Maintenance',
    enum: ['Good', 'Needs Maintenance', 'Damaged'],
  })
  @IsIn(['Good', 'Needs Maintenance', 'Damaged'])
  condition!: string;
}
