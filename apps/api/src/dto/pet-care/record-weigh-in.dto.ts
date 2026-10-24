import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, Max, Min } from 'class-validator';

export class RecordWeighInDto {
  @ApiProperty({ example: 12.5 })
  @IsNumber()
  @Min(0.1)
  @Max(200)
  weight_kg!: number;
}
