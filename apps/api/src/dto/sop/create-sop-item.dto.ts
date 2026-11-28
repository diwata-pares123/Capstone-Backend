import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString } from 'class-validator';

const SOP_ROLES = ['frontdesk', 'pet_attendant', 'pet_groomer'] as const;
const SOP_SHIFTS = ['Opening', 'During shift', 'Closing'] as const;

export class CreateSopItemDto {
  @ApiProperty({ example: 'frontdesk', enum: SOP_ROLES })
  @IsString()
  @IsIn(SOP_ROLES)
  role!: string;

  @ApiProperty({ example: 'Opening', enum: SOP_SHIFTS })
  @IsString()
  @IsIn(SOP_SHIFTS)
  shift!: string;

  @ApiProperty({ example: 'Count opening cash float and record it' })
  @IsString()
  @IsNotEmpty()
  text!: string;
}
