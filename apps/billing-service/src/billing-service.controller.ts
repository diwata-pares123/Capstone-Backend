import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { BillingServiceService } from './billing-service.service';

@Controller()
export class BillingServiceController {
  constructor(private readonly billingService: BillingServiceService) {}

  // Triggered by the POS Magic Endpoint to append the scan to the bill
  @MessagePattern({ cmd: 'append_to_bill' })
  async appendToBill(@Payload() data: any) {
    return this.billingService.appendToBill(data);
  }

  // Fulfills GET /api/billing/:service_request_id (Compile Final Bill)
  @MessagePattern({ cmd: 'compile_bill' })
  async compileBill(@Payload() data: { service_request_id: string; token: string }) {
    return this.billingService.compileBill(data);
  }

  // Fulfills PATCH /api/billing/pay/:service_request_id (Payment Completion & ITIL Close)
  @MessagePattern({ cmd: 'pay_bill' })
  async payBill(@Payload() data: any) {
    return this.billingService.payBill(data);
  }
}