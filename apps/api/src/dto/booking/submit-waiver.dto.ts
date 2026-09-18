import { ApiProperty } from '@nestjs/swagger';

export class SubmitWaiverDto {
  @ApiProperty({ example: 'e7916dac-e5cc-4bf0-8f5e-aae3a30fbdaa' })
  booking_id!: string;

  @ApiProperty({ example: '88888888-8888-8888-8888-888888888888' })
  pet_id!: string;

  @ApiProperty({ example: 'I agree to the terms and conditions of the pet care facility safety policies.' })
  waiver_content!: string;

  @ApiProperty({ example: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' })
  signature_data!: string;
}
