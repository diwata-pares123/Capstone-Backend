// apps/api/src/auth/auth.controller.ts
import { Controller, Post, Body } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller('auth') // This makes the base route /api/auth
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // This listens for POST /api/auth/signup
  @Post('signup')
  async signUp(@Body() body: any) {
    return this.authService.signUp(body);
  }

  // This listens for POST /api/auth/login
  @Post('login')
  async login(@Body() body: any) {
    return this.authService.login(body);
  }
}