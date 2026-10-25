import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Min } from 'class-validator';

// Every field optional -- partial update, only the ones the client sends
// are changed. Matches the FE's own placeholder copy: "branch details,
// operating hours, and tax information."
export class UpdateBusinessSettingsDto {
  @ApiPropertyOptional({ example: 'Pawsitive Pet Care' })
  @IsOptional()
  @IsString()
  business_name?: string;

  @ApiPropertyOptional({ example: '123 Example St, Quezon City' })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ example: '09171234567' })
  @IsOptional()
  @IsString()
  contact_number?: string;

  @ApiPropertyOptional({ example: 'contact@pawsitive.ph' })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional({ example: '09:00' })
  @IsOptional()
  @IsString()
  opening_time?: string;

  @ApiPropertyOptional({ example: '18:00' })
  @IsOptional()
  @IsString()
  closing_time?: string;

  @ApiPropertyOptional({ example: 'Monday - Saturday' })
  @IsOptional()
  @IsString()
  days_open?: string;

  @ApiPropertyOptional({ example: '123-456-789-000' })
  @IsOptional()
  @IsString()
  tax_id?: string;

  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  tax_rate_percent?: number;
}
