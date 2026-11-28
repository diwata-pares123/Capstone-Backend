import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

const UPDATE_TYPES = [
  'Arrival',
  'Meal Time',
  'Playtime',
  'Walk',
  'Grooming — Before',
  'Grooming — After',
  'Rest / Nap',
  'Health Check',
  'Ready for Pick-up',
  'Other',
];

// Matches LiveUpdatesView.jsx's composer exactly. Image-only (confirmed
// business decision) — media is a data URL ('data:image/jpeg;base64,...'),
// same shape LiveCameraCapture.jsx already produces for a photo. A video
// data URL is rejected server-side on its mime, regardless of what the FE
// sends — see qr-tracking.service.ts's createLiveUpdate.
export class CreateLiveUpdateDto {
  @ApiProperty({ example: 'a1b2c3d4-1111-4a2b-9c3d-abcdef123456' })
  @IsUUID()
  booking_id!: string;

  @ApiPropertyOptional({ example: 'f037857e-0dd2-4306-842b-dce9f527c408' })
  @IsOptional()
  @IsUUID()
  pet_id?: string;

  @ApiProperty({ example: 'Playtime', enum: UPDATE_TYPES })
  @IsIn(UPDATE_TYPES)
  title!: string;

  @ApiPropertyOptional({ example: 'Having a great time in the play area!' })
  @IsOptional()
  @IsString()
  caption?: string;

  @ApiProperty({ example: 'data:image/jpeg;base64,/9j/4AAQSkZJRg...' })
  @IsString()
  @IsNotEmpty()
  media!: string;

  @ApiProperty({
    example: 'image/jpeg',
    enum: ['image/jpeg', 'image/png', 'image/webp'],
  })
  @IsIn(['image/jpeg', 'image/png', 'image/webp'])
  mime!: string;
}
