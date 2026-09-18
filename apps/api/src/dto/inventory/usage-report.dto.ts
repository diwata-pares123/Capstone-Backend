import { ApiProperty } from '@nestjs/swagger';

export class UsageReportDto {
  @ApiProperty({ example: '2026-08-01' })
  start_date!: string;

  @ApiProperty({ example: '2026-08-31' })
  end_date!: string;

  @ApiProperty({ example: 'YOUR_SUPABASE_JWT_HERE', required: false, description: 'Optional — falls back to the Authorization header token if omitted.' })
  token?: string;
}
