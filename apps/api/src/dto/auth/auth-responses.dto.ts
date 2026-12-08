import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Documentation-only response shapes — see qr-tracking-responses.dto.ts for
// why these exist and why they're safe. Field lists taken directly from
// apps/api/src/auth/auth.service.ts and libs/common/src/rbac/rbac.guard.ts
// (for getProfile, which echoes request.user set by the guard).

export class AccountRecordDto {
  @ApiProperty() user_id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty() role_id!: number;
  @ApiProperty() is_active!: boolean;
  @ApiProperty() created_at!: string;
}

// GAP FIX (write-through): createAccount now returns the full created
// record (AccountRecordDto, declared above so this can reference it
// directly — class declarations aren't hoisted, so the order matters)
// instead of just {user_id, role_id} — the frontend can push this
// straight into its local accounts list instead of refetching
// GET /auth/accounts after every create.
export class SignUpResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
  @ApiProperty({ type: AccountRecordDto }) data!: AccountRecordDto;
}

export class AuthUserProfileDto {
  @ApiProperty() user_id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty() role_id!: number;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'groomer',
    description:
      "Only meaningful when role_id is 3 — 'attendant' or 'groomer'. Null/absent for every other role.",
  })
  specialization?: string | null;
  @ApiProperty({ description: 'When this account was created — used as "Member since" in Settings.' })
  created_at!: string;
  @ApiPropertyOptional({ nullable: true, example: '09171234567' })
  phone?: string | null;
}

export class LoginDataDto {
  @ApiProperty() access_token!: string;
  @ApiProperty({
    description:
      'Pass this to POST /auth/refresh once access_token expires (1 hour) to get a new pair without asking the user to log in again.',
  })
  refresh_token!: string;
  @ApiProperty({ type: AuthUserProfileDto }) user!: AuthUserProfileDto;
}

export class LoginResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: LoginDataDto }) data!: LoginDataDto;
}

export class RefreshTokenDataDto {
  @ApiProperty() access_token!: string;
  @ApiProperty({
    description:
      'A new refresh_token — the old one is single-use, store this one for the next refresh.',
  })
  refresh_token!: string;
}

export class RefreshTokenResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: RefreshTokenDataDto }) data!: RefreshTokenDataDto;
}

export class ChangePasswordResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
}

// Deliberately the same shape and the same generic message whether or not
// the email matched a real account -- never reveals which emails are
// registered.
export class ForgotPasswordResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({
    example:
      'If an account exists for this email, a password reset link has been sent.',
  })
  message!: string;
}

export class ResetPasswordResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
}

export class AuthMeDataDto {
  @ApiProperty() user_id!: string;
  @ApiProperty() role_id!: number;
  @ApiProperty({
    description: "The caller's own bearer token, echoed back as received",
  })
  access_token!: string;
}

export class GetProfileResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: AuthMeDataDto }) data!: AuthMeDataDto;
}

export class ListAccountsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [AccountRecordDto] }) data!: AccountRecordDto[];
}

// GAP FIX (write-through): setAccountActive now returns the updated
// record too, same reasoning as SignUpResponseDto above.
export class SetAccountActiveResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
  @ApiProperty({ type: AccountRecordDto }) data!: AccountRecordDto;
}

export class MarketingPreferenceResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() marketing_opt_in!: boolean;
}

export class UpdateProfileDataDto {
  @ApiProperty() user_id!: string;
  @ApiProperty() name!: string;
  @ApiPropertyOptional({ nullable: true }) phone?: string | null;
}

export class UpdateProfileResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
  @ApiProperty({ type: UpdateProfileDataDto }) data!: UpdateProfileDataDto;
}

export class SendMarketingEmailResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
  @ApiProperty({
    description:
      'How many opted-in Pet Owners this was queued for at request time — dispatch itself is fire-and-forget and happens after this response.',
  })
  recipient_count!: number;
}
