// apps/api/src/auth/auth.controller.ts
import { Controller, Post, Body, Get, UseGuards, Request } from '@nestjs/common';
import { AuthService } from './auth.service';
import { RolesGuard } from '../common/guards/rbac/rbac.guard';
// FIX 1: Added the extra '/roles' to match your folder structure
import { Roles } from '../common/decorators/roles/roles.decorator'; 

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