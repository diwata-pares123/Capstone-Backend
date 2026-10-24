import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';

// Partial update — every field optional, only the ones the client sends are
// changed. Same field set and bounds as CreatePetDto; owner_id, qr fields,
// and is_active are deliberately not here (not this endpoint's job).
export class UpdatePetDto {
  @ApiPropertyOptional({ example: 'Rocky' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: 'Dog' })
  @IsOptional()
  @IsString()
  species?: string;

  @ApiPropertyOptional({ example: 'Bulldog' })
  @IsOptional()
  @IsString()
  breed?: string;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(30)
  age?: number;

  @ApiPropertyOptional({ example: 45.0 })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(200)
  weight?: number;

  @ApiPropertyOptional({ example: 'Male' })
  @IsOptional()
  @IsString()
  sex?: string;

  @ApiPropertyOptional({ example: 'Up to date' })
  @IsOptional()
  @IsString()
  vaccination_status?: string;

  @ApiPropertyOptional({ example: 'None' })
  @IsOptional()
  @IsString()
  allergies?: string;

  @ApiPropertyOptional({ example: 'None' })
  @IsOptional()
  @IsString()
  medications?: string;

  @ApiPropertyOptional({ example: 'None' })
  @IsOptional()
  @IsString()
  dietary_restrictions?: string;

  @ApiPropertyOptional({ example: 'Calm' })
  @IsOptional()
  @IsString()
  temperament?: string;

  @ApiPropertyOptional({ example: 'Solitary' })
  @IsOptional()
  @IsString()
  social_preference?: string;
}
