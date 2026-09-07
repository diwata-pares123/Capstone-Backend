// apps/api/src/auth/auth.controller.ts
import { Controller, Post, Body, Get, UseGuards, Request } from '@nestjs/common';
import { AuthService } from './auth.service';
import { RolesGuard, Roles } from '@app/common'; // <-- FIXED IMPORT!

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  async signUp(@Body() body: any) {
    return this.authService.signUp(body);
  }

  @Post('login')
  async login(@Body() body: any) {
    return this.authService.login(body);
  }

  @Post('google-sync')
  async googleSync(@Body() body: any) {
    return this.authService.googleSync(body);
  }

  @Post('change-password')
  @UseGuards(RolesGuard)
  async changePassword(@Request() req: any, @Body() body: any) {
    return this.authService.changePassword(req.user.user_id, body);
  }

  @Get('me')
  @UseGuards(RolesGuard)
  @Roles(1, 2)
  // FIX 2: Explicitly declared 'req: any' to satisfy TypeScript
  getProfile(@Request() req: any) { 
    return {
      success: true,
      data: req.user
    };
  }
}