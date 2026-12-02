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

  // GAP FIX: POS scan essential-vs-add-on cap check -- counts this
  // booking's existing free (subtotal = 0) uses of a mapped-essential item,
  // compared against its uses_per_item allowance, decided by the gateway.
  @MessagePattern({ cmd: 'count_free_billing_uses' })
  async countFreeBillingUses(
    @Payload() data: { token: string; service_request_id: string; item_id: string },
  ) {
    return this.billingService.countFreeBillingUses(data);
  }

  // Fulfills GET /api/billing/:service_request_id (Compile Final Bill)
  @MessagePattern({ cmd: 'compile_bill' })
  async compileBill(
    @Payload() data: { service_request_id: string; token: string },
  ) {
    return this.billingService.compileBill(data);
  }

  // Fulfills PATCH /api/billing/pay/:service_request_id (Payment Completion & ITIL Close)
  @MessagePattern({ cmd: 'pay_bill' })
  async payBill(@Payload() data: any) {
    return this.billingService.payBill(data);
  }

  @MessagePattern({ cmd: 'upload_payment_proof' })
  async uploadPaymentProof(@Payload() data: any) {
    return this.billingService.uploadPaymentProof(data);
  }

  @MessagePattern({ cmd: 'get_my_payment_proofs' })
  async getMyPaymentProofs(
    @Payload() data: { token: string; callerId: string },
  ) {
    return this.billingService.getMyPaymentProofs(data);
  }

  @MessagePattern({ cmd: 'get_payment_proofs' })
  async getPaymentProofs(
    @Payload()
    data: {
      token: string;
      status?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.billingService.getPaymentProofs(data);
  }

  @MessagePattern({ cmd: 'review_payment_proof' })
  async reviewPaymentProof(
    @Payload()
    data: {
      callerId: string;
      proofId: string;
      decision: 'approved' | 'rejected';
      reason?: string;
    },
  ) {
    return this.billingService.reviewPaymentProof(data);
  }

  @MessagePattern({ cmd: 'log_cash_transaction' })
  async logCashTransaction(
    @Payload()
    data: {
      recordedBy: string;
      date: string;
      type: string;
      reference?: string;
      customer?: string;
      amount: number;
    },
  ) {
    return this.billingService.logCashTransaction(data);
  }

  @MessagePattern({ cmd: 'list_cash_transactions' })
  async listCashTransactions(@Payload() data: { date: string }) {
    return this.billingService.listCashTransactions(data);
  }

  @MessagePattern({ cmd: 'submit_cash_tally' })
  async submitCashTally(
    @Payload()
    data: {
      countedBy: string;
      date: string;
      openingFloat: number;
      countedCash: number;
      notes?: string;
    },
  ) {
    return this.billingService.submitCashTally(data);
  }

  @MessagePattern({ cmd: 'review_cash_tally' })
  async reviewCashTally(
    @Payload() data: { tallyId: string; reviewedBy: string },
  ) {
    return this.billingService.reviewCashTally(data);
  }

  @MessagePattern({ cmd: 'list_cash_tallies' })
  async listCashTallies() {
    return this.billingService.listCashTallies();
  }

  @MessagePattern({ cmd: 'get_reports_cash_summary' })
  async getReportsCashSummary(
    @Payload() data: { from: string; to: string },
  ) {
    return this.billingService.getReportsCashSummary(data);
  }
}
