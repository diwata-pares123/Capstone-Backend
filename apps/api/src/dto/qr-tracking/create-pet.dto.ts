import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreatePetDto {
  @ApiProperty({ example: 'Rocky' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  // GAP FIX: Business Owner/Front Desk could create a pet profile
  // (@Roles already allowed it) but had no way to assign it to the real
  // customer — the pet silently became owned by the staff member's own
  // account instead (confirmed: the service's owner-resolution line
  // ignored any passed owner_id entirely). Same pattern as
  // submit-feedback.dto.ts's on_behalf_of_owner_id — verified server-side
  // against a real Pet Owner account, not just trusted. Omitted entirely
  // for a Pet Owner's own self-registration.
  @ApiPropertyOptional({
    example: 'owner-uuid',
    description:
      "Business Owner/Front Desk only — register this pet under a real customer's account instead of the staff member's own. Must be a real Pet Owner (role_id 4) account, verified server-side. Not usable by Pet Owner.",
  })
  @IsOptional()
  @IsString()
  on_behalf_of_owner_id?: string;

  @ApiProperty({
    example: 'Dog',
    description:
      'Required — used later to match the pet to an available kennel during check-in.',
  })
  @IsString()
  @IsNotEmpty()
  species!: string;

  @ApiProperty({ example: 'Bulldog', required: false })
  @IsOptional()
  @IsString()
  breed?: string;

  // GAP FIX: defense-in-depth — the FE now blocks out-of-range values
  // before submit, but this endpoint had no server-side bound at all, so
  // a direct API call could still trigger a raw Postgres "numeric field
  // overflow" (empirically confirmed: weight 999 inserts fine, weight
  // 9999 overflows the real weight_kg column). Bounds below are generous
  // real-world limits, not the DB's actual ceiling, chosen to match the
  // FE's own validated range.
  @ApiProperty({ example: 2, required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(30)
  age?: number;

  @ApiProperty({ example: 45.0, required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(200)
  weight?: number;

  @ApiProperty({ example: 'Male', required: false })
  @IsOptional()
  @IsString()
  sex?: string;

  @ApiProperty({ example: 'Up to date', required: false })
  @IsOptional()
  @IsString()
  vaccination_status?: string;

  @ApiProperty({ example: 'None', required: false })
  @IsOptional()
  @IsString()
  allergies?: string;

  @ApiProperty({ example: 'None', required: false })
  @IsOptional()
  @IsString()
  medications?: string;

  @ApiProperty({ example: 'None', required: false })
  @IsOptional()
  @IsString()
  dietary_restrictions?: string;

  @ApiProperty({ example: 'Calm', required: false })
  @IsOptional()
  @IsString()
  temperament?: string;

  @ApiProperty({ example: 'Solitary', required: false })
  @IsOptional()
  @IsString()
  social_preference?: string;
}
