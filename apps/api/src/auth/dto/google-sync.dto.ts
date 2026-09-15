import { ApiProperty } from '@nestjs/swagger';

export class GoogleSyncDto {
  @ApiProperty({ example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...', description: 'Google-issued Supabase access token' })
  access_token!: string;
}
