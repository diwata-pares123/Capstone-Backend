import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class SubmitStyleReferenceDto {
  @ApiProperty({ example: 'e7916dac-e5cc-4bf0-8f5e-aae3a30fbdaa' })
  @IsString()
  @IsNotEmpty()
  booking_id!: string;

  @ApiProperty({ example: '88888888-8888-8888-8888-888888888888' })
  @IsString()
  @IsNotEmpty()
  pet_id!: string;

  @ApiPropertyOptional({ example: 'Keep the ears long, trim the tail short.' })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({
    example: 'data:image/jpeg;base64,/9j/4AAQSkZJRg...',
    description:
      'Reference photo of the desired style/cut — optional, uploaded to a private Storage bucket server-side, same pattern as waiver scans.',
  })
  @IsOptional()
  @IsString()
  image_base64?: string;

  @ApiPropertyOptional({ example: 'image/jpeg' })
  @IsOptional()
  @IsString()
  mime_type?: string;
}
