// apps/api/src/qr.controller.ts (NEW FILE IN GATEWAY)
import { Controller, Post, Get, Param, Body, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller('qr-tracking')
@UseGuards(RolesGuard)
export class QrGatewayController {
  // Injecting the TCP client that talks to the QR Microservice
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Post('generate')
  @Roles(1, 2)
  async generateQr(@Request() req: any, @Body('pet_id') petId: string) {
    // Forward to microservice
    return this.qrClient.send({ cmd: 'generate_qr' }, { 
      token: req.user.access_token, 
      petId 
    });
  }

  @Get('lookup/:qr_string')
  @Roles(1, 2, 3)
  async lookupQr(@Request() req: any, @Param('qr_string') qrString: string) {
    return this.qrClient.send({ cmd: 'lookup_qr' }, { 
      token: req.user.access_token, 
      qrString 
    });
  }

  @Post('check-in')
  @Roles(1, 2)
  async processCheckIn(
    @Request() req: any, 
    @Body('qr_string') qrString: string,
    @Body('service_request_id') serviceRequestId: string
  ) {
    return this.qrClient.send({ cmd: 'process_check_in' }, { 
      token: req.user.access_token, 
      qrString, 
      serviceRequestId 
    });
  }
}