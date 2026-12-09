import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  Inject,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
  ApiQuery,
} from '@nestjs/swagger';
import {
  RolesGuard,
  Roles,
  ConfirmationGuard,
  RequiresConfirmation,
} from '@app/common';
import { UploadPaymentProofDto } from './dto/payments/upload-payment-proof.dto';
import { RejectPaymentProofDto } from './dto/payments/reject-payment-proof.dto';
import { ConfirmActionDto } from './dto/shared/confirm-action.dto';
import {
  UploadPaymentProofResponseDto,
  GetMyPaymentProofsResponseDto,
  GetPaymentProofsResponseDto,
  ReviewPaymentProofResponseDto,
} from './dto/payments/payments-responses.dto';

// GAP FIX: manual payment-proof upload & review — no payment gateway
// exists, so a Pet Owner pays by bank transfer/GCash outside the app,
// uploads a screenshot, and Front Desk/Manager/BO approve or reject it.
// Owner microservice: Billing Service (new billing.payment_proofs
// table) — but approving/rejecting also has to flip the referenced
// booking's/order's own payment_status, which billing-service doesn't
// own. Same shape as pos.controller.ts's handleBarcodeScan: the gateway
// chains two TCP calls (billing first, then booking/inventory) rather
// than having one microservice write into another's schema directly.
@ApiTags('Payments')
@ApiBearerAuth()
@Controller('payments')
@UseGuards(RolesGuard)
export class PaymentsGatewayController {
  constructor(
    @Inject('BILLING_SERVICE') private readonly billingClient: ClientProxy,
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
    @Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy,
  ) {}

  @Post('proof')
  @Roles(4) // Pet Owner only — their own booking/order, verified server-side.
  @ApiOperation({
    summary:
      'Upload (or re-upload) a manual payment proof screenshot for a booking or shop order',
  })
  @ApiResponse({ status: 201, type: UploadPaymentProofResponseDto })
  async uploadProof(@Request() req: any, @Body() body: UploadPaymentProofDto) {
    // GAP FIX: the 15-minute payment-proof-upload window means a
    // booking's proof can now arrive after its slot already expired.
    // Checked here, before billing-service ever sees the proof: reinstate
    // silently if the slot's still unclaimed, reject with a clear message
    // if someone else already took it (no-op, and never called, for
    // reference_type 'order' or any booking that never expired).
    if (body.reference_type === 'booking') {
      await firstValueFrom(
        this.bookingClient.send(
          { cmd: 'check_booking_for_proof_upload' },
          { bookingId: body.reference_id },
        ),
      );
    }
    return this.billingClient.send(
      { cmd: 'upload_payment_proof' },
      {
        token: req.user.access_token,
        callerId: req.user.user_id,
        referenceType: body.reference_type,
        referenceId: body.reference_id,
        amount: body.amount,
        referenceNumber: body.reference_number,
        imageBase64: body.image_base64,
        mimeType: body.mime_type,
      },
    );
  }

  @Get('mine')
  @Roles(4)
  @ApiOperation({
    summary:
      'Check the status of your own payment proofs (across all your bookings/orders)',
  })
  @ApiResponse({ status: 200, type: GetMyPaymentProofsResponseDto })
  getMine(@Request() req: any) {
    return this.billingClient.send(
      { cmd: 'get_my_payment_proofs' },
      { token: req.user.access_token, callerId: req.user.user_id },
    );
  }

  @Get('queue')
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager
  @ApiOperation({
    summary:
      'Pending-review queue of payment proofs (defaults to pending_review only)',
  })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  @ApiResponse({ status: 200, type: GetPaymentProofsResponseDto })
  getQueue(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.billingClient.send(
      { cmd: 'get_payment_proofs' },
      {
        token: req.user.access_token,
        status: 'pending_review',
        page,
        pageSize,
      },
    );
  }

  @Get()
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager — read-only full history across every status.
  // GAP FIX: Front Desk had no way to see anything they'd already
  // reviewed — the queue above only ever shows pending_review, and this
  // was Manager/BO-only. Read access only: approve/reject below still
  // require a proof to be pending_review (the existing 409 guard on
  // re-reviewing stays in force), so this doesn't grant any new ability
  // to edit a past decision — Front Desk still can't un-approve/
  // un-reject their own prior review.
  @ApiOperation({
    summary:
      'Full paginated payment-proof list across every status, optionally filtered (read-only for Front Desk)',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    description: 'pending_review | approved | rejected',
  })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  @ApiResponse({ status: 200, type: GetPaymentProofsResponseDto })
  getAll(
    @Request() req: any,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.billingClient.send(
      { cmd: 'get_payment_proofs' },
      { token: req.user.access_token, status, page, pageSize },
    );
  }

  @Patch(':proof_id/approve')
  @Roles(1, 2, 5)
  @UseGuards(ConfirmationGuard)
  @RequiresConfirmation()
  @ApiOperation({
    summary:
      'Approve a payment proof — marks the booking/order paid. Requires "confirmed": true in the body.',
  })
  @ApiResponse({ status: 200, type: ReviewPaymentProofResponseDto })
  async approve(
    @Request() req: any,
    @Param('proof_id') proofId: string,
    @Body() _body: ConfirmActionDto,
  ) {
    const result: any = await firstValueFrom(
      this.billingClient.send(
        { cmd: 'review_payment_proof' },
        { callerId: req.user.user_id, proofId, decision: 'approved' },
      ),
    );
    await this.flipReferencePaymentStatus(
      proofId,
      'approved',
      result.reference_type,
      result.reference_id,
      'paid',
    );
    return result;
  }

  @Patch(':proof_id/reject')
  @Roles(1, 2, 5)
  @UseGuards(ConfirmationGuard)
  @RequiresConfirmation()
  @ApiOperation({
    summary:
      'Reject a payment proof — the Pet Owner sees the reason and can re-upload. Requires "confirmed": true in the body.',
  })
  @ApiResponse({ status: 200, type: ReviewPaymentProofResponseDto })
  async reject(
    @Request() req: any,
    @Param('proof_id') proofId: string,
    @Body() body: RejectPaymentProofDto,
  ) {
    const result: any = await firstValueFrom(
      this.billingClient.send(
        { cmd: 'review_payment_proof' },
        {
          callerId: req.user.user_id,
          proofId,
          decision: 'rejected',
          reason: body.reason,
        },
      ),
    );
    await this.flipReferencePaymentStatus(
      proofId,
      'rejected',
      result.reference_type,
      result.reference_id,
      'rejected',
    );
    return result;
  }

  // billing-service only ever updates its own payment_proofs row — the
  // actual payment_status write happens here, in the gateway, against
  // whichever service genuinely owns that schema. Fire-and-confirm: if
  // this second call fails, the proof's own status has already changed,
  // so the error surfaces as a real 500 rather than silently leaving
  // the booking/order's payment_status stale — same "don't swallow a
  // partial failure" principle as everywhere else sensitive in this app.
  // GAP FIX: the bare rethrow used to surface whatever generic message the
  // booking/inventory service happened to throw (e.g. "Booking not
  // found.") with no mention that the proof itself had already flipped --
  // a reviewer seeing that 500 had no way to know half the action already
  // took effect. Wrapped so the message always states both facts plainly:
  // the proof's own review already went through, this second write didn't,
  // and the reference's payment_status needs manual reconciliation.
  private async flipReferencePaymentStatus(
    proofId: string,
    decision: 'approved' | 'rejected',
    referenceType: string,
    referenceId: string,
    paymentStatus: string,
  ) {
    try {
      if (referenceType === 'booking') {
        await firstValueFrom(
          this.bookingClient.send(
            { cmd: 'set_booking_payment_status' },
            { bookingId: referenceId, paymentStatus },
          ),
        );
      } else {
        await firstValueFrom(
          this.inventoryClient.send(
            { cmd: 'set_order_payment_status' },
            { orderId: referenceId, paymentStatus },
          ),
        );
      }
    } catch (err: any) {
      throw new Error(
        `Payment proof ${proofId} was already marked ${decision}, but updating ` +
          `the ${referenceType} ${referenceId}'s payment_status to "${paymentStatus}" failed. ` +
          `Manual reconciliation required. Underlying error: ${JSON.stringify(err?.message ?? err)}`,
      );
    }
  }
}
