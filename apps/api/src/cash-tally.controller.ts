import {
  Controller,
  Post,
  Patch,
  Get,
  Param,
  Body,
  Query,
  UseGuards,
  Request,
  Inject,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { LogCashTransactionDto } from './dto/billing/log-cash-transaction.dto';
import { SubmitCashTallyDto } from './dto/billing/submit-cash-tally.dto';
import {
  LogCashTransactionResponseDto,
  ListCashTransactionsResponseDto,
  SubmitCashTallyResponseDto,
  ListCashTalliesResponseDto,
} from './dto/billing/cash-tally-responses.dto';

// Own controller (not folded into billing.controller.ts) to avoid any
// path collision with that controller's existing GET /billing/:service_
// request_id wildcard route. Front Desk logs transactions + submits the
// daily count; Manager/BO review. expected_cash is always computed
// server-side, never stored — confirmed live that real payment_method
// data is 100% null everywhere, so this can't be derived automatically
// the way card/GCash payments can.
@ApiTags('Cash Tally')
@ApiBearerAuth()
@Controller('billing/cash-tally')
@UseGuards(RolesGuard)
export class CashTallyGatewayController {
  constructor(
    @Inject('BILLING_SERVICE') private readonly billingClient: ClientProxy,
  ) {}

  @Post('transactions')
  @Roles(2)
  @ApiOperation({ summary: 'Log a single cash transaction as it happens' })
  @ApiResponse({ status: 201, type: LogCashTransactionResponseDto })
  async logCashTransaction(
    @Request() req: any,
    @Body() body: LogCashTransactionDto,
  ) {
    return this.billingClient.send(
      { cmd: 'log_cash_transaction' },
      { recordedBy: req.user.user_id, ...body },
    );
  }

  @Get('transactions')
  @Roles(1, 2, 5)
  @ApiOperation({ summary: 'List logged cash transactions for a date' })
  @ApiQuery({ name: 'date', required: true, example: '2026-10-24' })
  @ApiResponse({ status: 200, type: ListCashTransactionsResponseDto })
  async listCashTransactions(@Query('date') date: string) {
    return this.billingClient.send({ cmd: 'list_cash_transactions' }, { date });
  }

  @Post('submit')
  @Roles(2)
  @ApiOperation({
    summary:
      "Submit (or update, before review) the day's counted cash. expected_cash is computed server-side, never trusted from the client.",
  })
  @ApiResponse({ status: 201, type: SubmitCashTallyResponseDto })
  async submitCashTally(@Request() req: any, @Body() body: SubmitCashTallyDto) {
    return this.billingClient.send(
      { cmd: 'submit_cash_tally' },
      {
        countedBy: req.user.user_id,
        date: body.date,
        openingFloat: body.opening_float,
        countedCash: body.counted_cash,
        notes: body.notes,
      },
    );
  }

  @Patch(':tally_id/review')
  @Roles(1, 5)
  @ApiOperation({ summary: 'Mark a cash tally reviewed' })
  @ApiResponse({ status: 200, type: SubmitCashTallyResponseDto })
  async reviewCashTally(
    @Request() req: any,
    @Param('tally_id') tallyId: string,
  ) {
    return this.billingClient.send(
      { cmd: 'review_cash_tally' },
      { tallyId, reviewedBy: req.user.user_id },
    );
  }

  // GAP FIX: a plain GET here with no further path segment collided with
  // billing.controller.ts's existing GET /billing/:service_request_id
  // wildcard (registered first in api.module.ts — Nest matches by
  // registration order across controllers, not by class grouping), which
  // was treating "cash-tally" itself as a service_request_id and
  // swallowing the request before this route was ever reached. Confirmed
  // live via the real error. A dedicated path segment sidesteps this
  // regardless of registration order, rather than relying on fragile
  // ordering to keep working.
  @Get('list')
  @Roles(1, 2, 5)
  @ApiOperation({ summary: 'List all cash tallies, newest first' })
  @ApiResponse({ status: 200, type: ListCashTalliesResponseDto })
  async listCashTallies() {
    return this.billingClient.send({ cmd: 'list_cash_tallies' }, {});
  }
}
