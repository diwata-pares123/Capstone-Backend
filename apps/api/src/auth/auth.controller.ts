// apps/api/src/auth/auth.controller.ts
import { Controller, Post, Body, Get, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { RolesGuard, Roles } from '@app/common'; // <-- FIXED IMPORT!
import { SignUpDto } from './dto/signup.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleSyncDto } from './dto/google-sync.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import {
  SignUpResponseDto,
  LoginResponseDto,
  ChangePasswordResponseDto,
  GetProfileResponseDto,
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

  @Post('google-sync')
  @ApiOperation({ summary: 'Sync a Google-authenticated Supabase session, creating the profile row if new' })
  @ApiResponse({ status: 201, type: LoginResponseDto })
  async googleSync(@Body() body: GoogleSyncDto) {
    return this.authService.googleSync(body);
  }

  @Post('change-password')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Change the current user\'s password' })
  @ApiResponse({ status: 201, type: ChangePasswordResponseDto })
  async changePassword(@Request() req: any, @Body() body: ChangePasswordDto) {
    return this.authService.changePassword(req.user.user_id, body);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 2)
  @ApiOperation({ summary: 'Get the current authenticated user\'s profile (Business Owner / Front Desk)' })
  @ApiResponse({ status: 200, type: GetProfileResponseDto })
  // FIX 2: Explicitly declared 'req: any' to satisfy TypeScript
  getProfile(@Request() req: any) {
    return {
      success: true,
      data: req.user
    };
  }
}