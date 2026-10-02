import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';

export class CreatePetDto {
  @ApiProperty({ example: 'Rocky' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'Dog', description: 'Required — used later to match the pet to an available kennel during check-in.' })
  @IsString()
  @IsNotEmpty()
  species!: string;

  @ApiProperty({ example: 'Bulldog', required: false })
  @IsOptional()
  @IsString()
  breed?: string;

  // GAP FIX: defense-in-depth — the FE now blocks out-of-range values
  // before submit, but this endpoint had no server-side bound at all, so
  // a direct API call could still trigger a raw Postgres "numeric field
  // overflow" (empirically confirmed: weight 999 inserts fine, weight
  // 9999 overflows the real weight_kg column). Bounds below are generous
  // real-world limits, not the DB's actual ceiling, chosen to match the
  // FE's own validated range.
  @ApiProperty({ example: 2, required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(30)
  age?: number;

  @ApiProperty({ example: 45.0, required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(200)
  weight?: number;

  @ApiProperty({ example: 'Male', required: false })
  @IsOptional()
  @IsString()
  sex?: string;

  @ApiProperty({ example: 'Up to date', required: false })
  @IsOptional()
  @IsString()
  vaccination_status?: string;

  @ApiProperty({ example: 'None', required: false })
  @IsOptional()
  @IsString()
  allergies?: string;

  @ApiProperty({ example: 'None', required: false })
  @IsOptional()
  @IsString()
  medications?: string;

  @ApiProperty({ example: 'None', required: false })
  @IsOptional()
  @IsString()
  dietary_restrictions?: string;

  @ApiProperty({ example: 'Calm', required: false })
  @IsOptional()
  @IsString()
  temperament?: string;

  @ApiProperty({ example: 'Solitary', required: false })
  @IsOptional()
  @IsString()
  social_preference?: string;
}
