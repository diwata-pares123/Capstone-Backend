import { Controller, Get, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { LandingHighlightsResponseDto } from './dto/public/public-responses.dto';

// Thin proxy to the QR Tracking microservice — same shape as
// promotions.controller.ts's public GET. No @UseGuards here on purpose:
// this backs the public Landing Page, which has no token to send. The
// actual logic (reusing getExecutiveDashboard's active-pets count and
// getFeedback's rating/testimonial data) lives in qr-tracking.service.ts,
// not here.
@ApiTags('Public')
@Controller('public')
export class PublicGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Get('landing-highlights')
  @ApiOperation({
    summary: 'Public landing page stats and testimonials (no auth required)',
  })
  @ApiResponse({ status: 200, type: LandingHighlightsResponseDto })
  async getLandingHighlights() {
    return this.qrClient.send({ cmd: 'get_landing_highlights' }, {});
  }
}
