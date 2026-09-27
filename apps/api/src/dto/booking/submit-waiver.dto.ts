import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class SubmitWaiverDto {
  @ApiProperty({ example: 'e7916dac-e5cc-4bf0-8f5e-aae3a30fbdaa' })
  @IsString()
  @IsNotEmpty()
  booking_id!: string;

  @ApiProperty({ example: '88888888-8888-8888-8888-888888888888' })
  @IsString()
  @IsNotEmpty()
  pet_id!: string;

  @ApiProperty({ example: 'I agree to the terms and conditions of the pet care facility safety policies.' })
  @IsString()
  @IsNotEmpty()
  waiver_content!: string;

  @ApiProperty({ example: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' })
  @IsString()
  @IsNotEmpty()
  signature_data!: string;
}
