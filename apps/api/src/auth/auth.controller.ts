// apps/api/src/auth/auth.controller.ts
import {
  Controller,
  Post,
  Patch,
  Body,
  Get,
  Param,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { RolesGuard, Roles } from '@app/common'; // <-- FIXED IMPORT!
import { SignUpDto } from './dto/signup.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleSyncDto } from './dto/google-sync.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { CreateAccountDto } from './dto/create-account.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { UpdateMarketingPreferenceDto } from './dto/update-marketing-preference.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { SendMarketingEmailDto } from './dto/send-marketing-email.dto';
import {
  SignUpResponseDto,
  LoginResponseDto,
  RefreshTokenResponseDto,
  ChangePasswordResponseDto,
  ForgotPasswordResponseDto,
  ResetPasswordResponseDto,
  GetProfileResponseDto,
  ListAccountsResponseDto,
  SetAccountActiveResponseDto,
  MarketingPreferenceResponseDto,
  UpdateProfileResponseDto,
  SendMarketingEmailResponseDto,
} from '../dto/auth/auth-responses.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Register a new account' })
  @ApiResponse({ status: 201, type: SignUpResponseDto })
  async signUp(@Body() body: SignUpDto) {
    return this.authService.signUp(body);
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Log in with email and password' })
  @ApiResponse({ status: 201, type: LoginResponseDto })
  async login(@Body() body: LoginDto) {
    return this.authService.login(body);
  }

  @Post('refresh')
  @ApiOperation({
    summary:
      'Exchange a refresh_token (from /auth/login) for a new access_token/refresh_token pair, without re-prompting the user to log in',
  })
  @ApiResponse({ status: 201, type: RefreshTokenResponseDto })
  async refresh(@Body() body: RefreshTokenDto) {
    return this.authService.refresh(body);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Request a password reset email. Always returns the same generic success message, whether or not the email matches an account.',
  })
  @ApiResponse({ status: 201, type: ForgotPasswordResponseDto })
  async forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Set a new password using the token from a forgot-password email (valid 1 hour, single-use).',
  })
  @ApiResponse({ status: 201, type: ResetPasswordResponseDto })
  async resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body.token, body.new_password);
  }

  @Post('google-sync')
  @ApiOperation({
    summary:
      'Sync a Google-authenticated Supabase session, creating the profile row if new',
  })
  @ApiResponse({ status: 201, type: LoginResponseDto })
  async googleSync(@Body() body: GoogleSyncDto) {
    return this.authService.googleSync(body);
  }

  @Post('change-password')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: "Change the current user's password" })
  @ApiResponse({ status: 201, type: ChangePasswordResponseDto })
  async changePassword(@Request() req: any, @Body() body: ChangePasswordDto) {
    return this.authService.changePassword(req.user.user_id, body);
  }

  // GAP FIX: Settings' display name/phone edits only ever flipped local
  // React state, on every role (Pet Owner's own SettingsPage and every
  // staff view's shared InlineSettings) -- no backend call existed, so a
  // changed name/phone was lost on next login. No @Roles() here, same as
  // changePassword above -- any authenticated role updates only their own
  // row (req.user.user_id), not an arbitrary one.
  @Patch('me')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: "Update the current user's own name/phone" })
  @ApiResponse({ status: 200, type: UpdateProfileResponseDto })
  async updateProfile(@Request() req: any, @Body() body: UpdateProfileDto) {
    return this.authService.updateProfile(req.user.user_id, body);
  }

  // GAP FIX: Settings page's Marketing emails toggle previously flipped
  // local React state only, no backend call at all. Pet-Owner-scoped --
  // this is a customer consent setting, not something a staff account needs.
  @Get('me/marketing-preference')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiOperation({ summary: "Get the current Pet Owner's marketing-email preference" })
  @ApiResponse({ status: 200, type: MarketingPreferenceResponseDto })
  async getMarketingPreference(@Request() req: any) {
    return this.authService.getMarketingPreference(req.user.user_id);
  }

  @Patch('me/marketing-preference')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiOperation({ summary: "Set the current Pet Owner's marketing-email preference" })
  @ApiResponse({ status: 200, type: MarketingPreferenceResponseDto })
  async updateMarketingPreference(
    @Request() req: any,
    @Body() body: UpdateMarketingPreferenceDto,
  ) {
    return this.authService.updateMarketingPreference(
      req.user.user_id,
      body.marketing_opt_in,
    );
  }

  // GAP FIX: canSendMarketingEmail existed with nothing calling it -- this
  // is the real send feature. Business-Owner-only; fire-and-forget (see
  // auth.service.ts's own comment) so this responds with a recipient count
  // immediately rather than blocking on every Resend call.
  @Post('marketing/send')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1)
  @ApiOperation({
    summary:
      'Send a marketing email to every opted-in, active Pet Owner. Fire-and-forget -- responds with the recipient count immediately, dispatch happens after.',
  })
  @ApiResponse({ status: 201, type: SendMarketingEmailResponseDto })
  async sendMarketingEmail(@Body() body: SendMarketingEmailDto) {
    return this.authService.sendMarketingEmail(
      body.subject,
      body.html,
      body.test_email,
    );
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 2)
  @ApiOperation({
    summary:
      "Get the current authenticated user's profile (Business Owner / Front Desk)",
  })
  @ApiResponse({ status: 200, type: GetProfileResponseDto })
  // FIX 2: Explicitly declared 'req: any' to satisfy TypeScript
  getProfile(@Request() req: any) {
    return {
      success: true,
      data: req.user,
    };
  }

  // =====================================
  // ACCOUNT MANAGEMENT (Business Owner, Manager)
  // =====================================
  @Post('accounts')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5)
  @ApiOperation({
    summary:
      'Staff-only: create an account of any role (Manager cannot create role_id 1)',
  })
  @ApiResponse({ status: 201, type: SignUpResponseDto })
  async createAccount(@Request() req: any, @Body() body: CreateAccountDto) {
    return this.authService.createAccountByStaff(req.user.role_id, body);
  }

  // GAP FIX: Front Desk's own Staff tab (FrontdeskView.jsx) calls this
  // exact endpoint and has been getting a 403 the whole time — read-only
  // access only, the write endpoints below (create/deactivate/reactivate)
  // stay Business Owner/Manager only, unchanged.
  @Get('accounts')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 2, 5)
  @ApiOperation({
    summary:
      'Staff-only: list all accounts (Manager/Front Desk do not see Business Owner accounts)',
  })
  @ApiQuery({ name: 'search', required: false })
  @ApiResponse({ status: 200, type: ListAccountsResponseDto })
  async listAccounts(@Request() req: any, @Query('search') search?: string) {
    return this.authService.listAccounts(req.user.role_id, search);
  }

  @Patch('accounts/:user_id/deactivate')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5)
  @ApiOperation({
    summary:
      'Staff-only: deactivate an account (blocks login and every API call, does not delete data)',
  })
  @ApiResponse({ status: 200, type: SetAccountActiveResponseDto })
  async deactivateAccount(
    @Request() req: any,
    @Param('user_id') userId: string,
  ) {
    return this.authService.setAccountActive(req.user.role_id, userId, false);
  }

  @Patch('accounts/:user_id/reactivate')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5)
  @ApiOperation({
    summary: 'Staff-only: reactivate a previously deactivated account',
  })
  @ApiResponse({ status: 200, type: SetAccountActiveResponseDto })
  async reactivateAccount(
    @Request() req: any,
    @Param('user_id') userId: string,
  ) {
    return this.authService.setAccountActive(req.user.role_id, userId, true);
  }
}
