import { Controller, Get, Patch, Body, Param, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller('billing')
@UseGuards(RolesGuard)
export class BillingGatewayController {
  constructor(@Inject('BILLING_SERVICE') private readonly billingClient: ClientProxy) {}

  // =====================================
  // SPRINT 4: BILLING & CHECKOUT
  // =====================================

  @Get(':service_request_id')
  @Roles(1, 2, 4) // BO, Front Desk, Pet Owner (to view their own bill)
  async compileFinalBill(@Request() req: any, @Param('service_request_id') serviceRequestId: string) {
    return this.billingClient.send(
      { cmd: 'compile_bill' }, 
      { 
        token: req.user.access_token, 
        service_request_id: serviceRequestId // FIX: Mapped to snake_case for the microservice
      }
    );
  }

  @Patch('pay/:service_request_id')
  @Roles(1, 2) // BO and Front Desk (Handles the actual payment)
  async processPayment(
    @Request() req: any, 
    @Param('service_request_id') serviceRequestId: string,
    @Body() body: { payment_method: string; amount_tendered: number }
  ) {
    return this.billingClient.send(
      { cmd: 'pay_bill' },  // FIX: Changed from 'process_payment' to 'pay_bill' to match microservice listener
      { 
        token: req.user.access_token, 
        service_request_id: serviceRequestId, // FIX: Mapped to snake_case
        ...body 
      }
    );
  }
}