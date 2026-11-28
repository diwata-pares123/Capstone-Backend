import { Controller, Get, Query, Request, UseGuards, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';

// GAP FIX: Generate Reports (SummaryReportsPage.jsx) used to compute every
// one of its numbers client-side from whatever bookings/inventory the FE
// happened to already have fetched -- its own independent aggregation,
// never verified against the database. Each number now comes from the
// service that actually owns that data (booking/billing/qr-tracking/
// inventory), orchestrated here the same way every other cross-service
// gateway endpoint in this app already works: sequential/parallel
// firstValueFrom calls, never a direct microservice-to-microservice call.
// Manager/Business Owner only, matching this page's existing audience.
const PERIODS = ['week', 'month', 'lastMonth', 'all'] as const;
type Period = (typeof PERIODS)[number];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
function isoOf(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Same date-range semantics as SummaryReportsPage.jsx's own PERIODS object
// -- this must stay a 1:1 match, or the FE's period picker would silently
// mean something different depending on which number it's looking at.
function resolveRange(period: Period): [string, string] {
  const today = new Date();
  if (period === 'week') {
    const start = new Date(today);
    start.setDate(today.getDate() - today.getDay());
    return [isoOf(start), isoOf(today)];
  }
  if (period === 'month') {
    return [`${isoOf(today).slice(0, 7)}-01`, isoOf(today)];
  }
  if (period === 'lastMonth') {
    const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const last = new Date(today.getFullYear(), today.getMonth(), 0);
    return [isoOf(first), isoOf(last)];
  }
  // GAP FIX: the FE's own PERIODS.all used ['0000-01-01', '9999-12-31'] as a
  // sentinel -- harmless there since it only ever did a plain JS string
  // comparison, never touched a real database. Postgres's date type has no
  // year zero at all and rejects "0000-01-01" outright ("date/time field
  // value out of range"), confirmed live the first time this range actually
  // reached a .gte() filter. 1900 safely predates any real data.
  return ['1900-01-01', '9999-12-31'];
}

@ApiTags('Reports')
@Controller('reports')
export class ReportsGatewayController {
  constructor(
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
    @Inject('BILLING_SERVICE') private readonly billingClient: ClientProxy,
    @Inject('QR_SERVICE') private readonly qrClient: ClientProxy,
    @Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy,
  ) {}

  @Get('summary')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5)
  @ApiOperation({
    summary:
      'Real, server-computed Generate Reports summary (bookings, money, operations). Manager/Business Owner only.',
  })
  @ApiQuery({ name: 'period', required: false, enum: PERIODS })
  @ApiResponse({ status: 200 })
  async getSummary(@Request() req: any, @Query('period') period?: string) {
    const resolvedPeriod: Period = (PERIODS as readonly string[]).includes(
      period || '',
    )
      ? (period as Period)
      : 'month';
    const [from, to] = resolveRange(resolvedPeriod);
    const token = req.user.access_token;

    const [bookings, cash, operations, inventory, waivers] =
      await Promise.all([
        firstValueFrom(
          this.bookingClient.send(
            { cmd: 'get_reports_bookings_summary' },
            { token, from, to, period: resolvedPeriod },
          ),
        ),
        firstValueFrom(
          this.billingClient.send(
            { cmd: 'get_reports_cash_summary' },
            { from, to },
          ),
        ),
        firstValueFrom(
          this.qrClient.send(
            { cmd: 'get_reports_operations_summary' },
            { from, to },
          ),
        ),
        firstValueFrom(
          this.inventoryClient.send(
            { cmd: 'get_reports_inventory_summary' },
            {},
          ),
        ),
        firstValueFrom(
          this.bookingClient.send(
            { cmd: 'list_waivers' },
            { status: 'pending_review', page: '1', pageSize: '1' },
          ),
        ),
      ]);

    return {
      success: true,
      period: resolvedPeriod,
      range: { from, to },
      bookings,
      cash,
      operations,
      inventory,
      waivers_pending: waivers?.pagination?.total ?? 0,
    };
  }
}
