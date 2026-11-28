import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class UpdateMarketingPreferenceDto {
  @ApiProperty({ example: false })
  @IsBoolean()
  marketing_opt_in!: boolean;
}
