import { ApiProperty } from '@nestjs/swagger';

export class CreatePetDto {
  @ApiProperty({ example: 'Rocky' })
  name!: string;

  @ApiProperty({ example: 'Dog', description: 'Required — used later to match the pet to an available kennel during check-in.' })
  species!: string;

  @ApiProperty({ example: 'Bulldog', required: false })
  breed?: string;

  @ApiProperty({ example: 2, required: false })
  age?: number;

  @ApiProperty({ example: 45.0, required: false })
  weight?: number;

  @ApiProperty({ example: 'Male', required: false })
  sex?: string;

  @ApiProperty({ example: 'Up to date', required: false })
  vaccination_status?: string;

  @ApiProperty({ example: 'None', required: false })
  allergies?: string;

  @ApiProperty({ example: 'None', required: false })
  medications?: string;

  @ApiProperty({ example: 'None', required: false })
  dietary_restrictions?: string;

  @ApiProperty({ example: 'Calm', required: false })
  temperament?: string;

  @ApiProperty({ example: 'Solitary', required: false })
  social_preference?: string;
}
