import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

// GAP FIX: Settings' display name/phone edits only ever flipped local React
// state across every role view -- no backend call existed at all, so a
// changed name/phone was lost on next login. Pet Owner and staff share this
// same endpoint since it's a self-service update of the caller's own row,
// not a role-specific action.
export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Jane Dela Cruz' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: '09171234567' })
  @IsOptional()
  @IsString()
  phone?: string;
}
