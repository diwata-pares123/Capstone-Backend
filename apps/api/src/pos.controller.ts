import {
  Controller,
  Post,
  Body,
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
import { RolesGuard, Roles } from '@app/common';
import { firstValueFrom } from 'rxjs';
import { BarcodeScanDto } from './dto/pos/barcode-scan.dto';
import { PosScanResponseDto } from './dto/pos/pos-responses.dto';

@ApiTags('POS')
@ApiBearerAuth()
@Controller('pos')
@UseGuards(RolesGuard)
export class PosGatewayController {
  constructor(
    @Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy,
    @Inject('BILLING_SERVICE') private readonly billingClient: ClientProxy,
    @Inject('QR_SERVICE') private readonly qrClient: ClientProxy,
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
  ) {}

  @Post('scan')
  @Roles(1, 2, 3) // <-- FIX: Pinayagan na natin ang Business Owner (1), Front Desk (2), at Groomer (3)
  @ApiOperation({
    summary:
      'Scan a barcode to deduct inventory; bills the service request unless ' +
      "the item is one of the service's included essentials (see service_type_supplies)",
  })
  @ApiResponse({ status: 201, type: PosScanResponseDto })
  async handleBarcodeScan(@Request() req: any, @Body() body: BarcodeScanDto) {
    const token = req.user.access_token;
    const workerUserId = req.user.user_id;
    const { barcode, service_request_id, quantity_used } = body;

    const inventoryResult = await firstValueFrom(
      this.inventoryClient.send(
        { cmd: 'deduct_inventory' },
        { token, barcode, quantity_used },
      ),
    );

    // GAP FIX: essential-vs-add-on. A scanned item that's part of the
    // booking's own service (e.g. shampoo for a Full Grooming, bedding for
    // Pet Hotel) only deducts stock -- it's already paid for in the
    // service's own price, so it shouldn't double-bill. A genuine add-on
    // (not mapped to the service type, or past its included allowance)
    // bills exactly as before. No microservice-to-microservice calls, so
    // the gateway resolves service_request -> booking -> service_type_id
    // itself before asking inventory whether this item is mapped essential
    // for that service type, and billing how many free uses this specific
    // booking has already had.
    let finalUnitPrice = inventoryResult.unit_price;
    let isEssential = false;
    let freeUse = false;
    try {
      const serviceRequest = await firstValueFrom(
        this.qrClient.send(
          { cmd: 'get_service_request' },
          { token, service_request_id },
        ),
      );
      const bookingServiceType = await firstValueFrom(
        this.bookingClient.send(
          { cmd: 'get_booking_service_type' },
          { bookingId: serviceRequest.data.booking_id },
        ),
      );
      const serviceTypeId = bookingServiceType?.service_type_id;

      if (serviceTypeId != null) {
        const essentialCheck = await firstValueFrom(
          this.inventoryClient.send(
            { cmd: 'check_essential_supply' },
            { token, service_type_id: serviceTypeId, item_id: inventoryResult.item_id },
          ),
        );
        isEssential = !!essentialCheck.is_essential;

        if (isEssential && essentialCheck.uses_per_item != null) {
          const usage = await firstValueFrom(
            this.billingClient.send(
              { cmd: 'count_free_billing_uses' },
              { token, service_request_id, item_id: inventoryResult.item_id },
            ),
          );
          const wouldBeUses = (usage.free_uses_so_far || 0) + quantity_used;
          freeUse = wouldBeUses <= essentialCheck.uses_per_item;
        }
      }
    } catch {
      // Best-effort: if any lookup in this chain fails (unmapped service
      // type, missing booking, etc.), fall through to billing at full
      // price -- the existing, always-correct behavior -- rather than
      // blocking a real scan over an essential-item convenience check.
      isEssential = false;
      freeUse = false;
    }
    if (isEssential && freeUse) finalUnitPrice = 0;

    // GAP FIX: gateway orchestration has no saga/rollback machinery (see
    // CLAUDE.md) -- without this, a billing failure here would leave stock
    // already deducted above with nothing charged for it, a silent
    // inventory/revenue inconsistency with no automated way back. On
    // failure, undo the deduction before rethrowing, so the caller still
    // sees the real billing error but the two services' data stays
    // consistent instead of drifting.
    let billingResult: any;
    try {
      billingResult = await firstValueFrom(
        this.billingClient.send(
          { cmd: 'append_to_bill' },
          {
            token,
            service_request_id,
            item_id: inventoryResult.item_id,
            quantity: quantity_used,
            unit_price: finalUnitPrice,
            scanned_by: workerUserId,
          },
        ),
      );
    } catch (billingError) {
      try {
        await firstValueFrom(
          this.inventoryClient.send(
            { cmd: 'restore_inventory_stock' },
            { item_id: inventoryResult.item_id, quantity: quantity_used },
          ),
        );
      } catch (restoreError: any) {
        throw new Error(
          `Billing failed AND the compensating stock restore also failed for item ${inventoryResult.item_id} ` +
            `(quantity ${quantity_used}) -- stock is now short by that amount with no bill added. ` +
            `Manual reconciliation required. Billing error: ${JSON.stringify(billingError)}. ` +
            `Restore error: ${JSON.stringify(restoreError?.message ?? restoreError)}`,
        );
      }
      throw billingError;
    }

    return {
      success: true,
      item_name: inventoryResult.item_name,
      deducted_quantity: quantity_used,
      remaining_stock: inventoryResult.remaining_stock,
      is_essential: isEssential && freeUse,
      billing: {
        bill_item_id: billingResult.billing_item_id,
        amount_added: billingResult.subtotal,
        message:
          isEssential && freeUse
            ? 'Included in this service -- no charge added.'
            : 'Cost automatically appended to service request bill.',
      },
    };
  }
}
