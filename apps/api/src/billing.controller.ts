import {
  Controller,
  Get,
  Patch,
  Body,
  Param,
  UseGuards,
  Request,
  Inject,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
} from '@nestjs/swagger';
import {
  RolesGuard,
  Roles,
  ConfirmationGuard,
  RequiresConfirmation,
} from '@app/common';
import { ProcessPaymentDto } from './dto/billing/process-payment.dto';
import {
  CompileBillResponseDto,
  ProcessPaymentResponseDto,
} from './dto/billing/billing-responses.dto';

@ApiTags('Billing')
@ApiBearerAuth()
@Controller('billing')
@UseGuards(RolesGuard)
export class BillingGatewayController {
  constructor(
    @Inject('BILLING_SERVICE') private readonly billingClient: ClientProxy,
  ) {}

  // =====================================
  // SPRINT 4: BILLING & CHECKOUT
  // =====================================

  @Get(':service_request_id')
  @Roles(1, 2, 4) // BO, Front Desk, Pet Owner (to view their own bill)
  @ApiOperation({ summary: 'Compile the final bill for a service request' })
  @ApiResponse({ status: 200, type: CompileBillResponseDto })
  async compileFinalBill(
    @Request() req: any,
    @Param('service_request_id') serviceRequestId: string,
  ) {
    return this.billingClient.send(
      { cmd: 'compile_bill' },
      {
        token: req.user.access_token,
        service_request_id: serviceRequestId, // FIX: Mapped to snake_case for the microservice
      },
    );
  }

  @Patch('pay/:service_request_id')
  @Roles(1, 2) // BO and Front Desk (Handles the actual payment)
  @UseGuards(ConfirmationGuard)
  @RequiresConfirmation()
  @ApiOperation({
    summary:
      'Process payment for a bill and close the ITIL ticket. Requires "confirmed": true in the body.',
  })
  @ApiResponse({ status: 200, type: ProcessPaymentResponseDto })
  async processPayment(
    @Request() req: any,
    @Param('service_request_id') serviceRequestId: string,
    @Body() body: ProcessPaymentDto,
  ) {
    return this.billingClient.send(
      { cmd: 'pay_bill' }, // FIX: Changed from 'process_payment' to 'pay_bill' to match microservice listener
      {
        token: req.user.access_token,
        service_request_id: serviceRequestId, // FIX: Mapped to snake_case
        ...body,
      },
    );
  }
}
