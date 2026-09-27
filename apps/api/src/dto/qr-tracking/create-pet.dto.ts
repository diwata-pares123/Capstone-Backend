import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';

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

  @ApiProperty({ example: 2, required: false })
  @IsOptional()
  @IsNumber()
  age?: number;

  @ApiProperty({ example: 45.0, required: false })
  @IsOptional()
  @IsNumber()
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
