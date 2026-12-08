import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class SendMarketingEmailDto {
  @ApiProperty({ example: 'Pawsitive December Grooming Special' })
  @IsString()
  @IsNotEmpty()
  subject!: string;

  @ApiProperty({
    example: '<p>Book a full groom this December and save 15%!</p>',
    description: 'Raw HTML, sent as-is to every opted-in Pet Owner.',
  })
  @IsString()
  @IsNotEmpty()
  html!: string;

  @ApiPropertyOptional({
    example: 'owner@example.com',
    description:
      'Send a preview to just this one address instead of the real fan-out -- the opted-in Pet Owner list is never queried or touched when this is present. Use this to check subject/html render correctly before sending to everyone.',
  })
  @IsOptional()
  @IsEmail()
  test_email?: string;
}
