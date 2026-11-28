import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class SubmitFeedbackDto {
  @ApiProperty({ example: 'insert-valid-completed-req-uuid' })
  @IsString()
  @IsNotEmpty()
  service_request_id!: string;

  @ApiProperty({ example: 5 })
  @IsInt()
  rating!: number;

  @ApiProperty({ example: 'Great care for my pet!', required: false })
  @IsOptional()
  @IsString()
  comments?: string;

  // GAP FIX: Front Desk-only (Business Owner too, since they're also not
  // the pet owner) — taking feedback over the phone for a customer who
  // can't submit it themselves. Must match the real owner of the booking
  // behind service_request_id, verified server-side, not just trusted.
  // Omitted entirely for a Pet Owner's own self-submission.
  @ApiPropertyOptional({
    example: 'owner-uuid',
    description:
      "Front Desk/Business Owner only — submitting on a customer's behalf. Must match the real booking owner; rejected otherwise. Not usable by Pet Owner.",
  })
  @IsOptional()
  @IsString()
  on_behalf_of_owner_id?: string;
}
