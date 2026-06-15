import { Controller, Post, Body, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';
import { firstValueFrom } from 'rxjs';

@Controller('pos')
@UseGuards(RolesGuard)
export class PosGatewayController {
  constructor(
    @Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy,
    @Inject('BILLING_SERVICE') private readonly billingClient: ClientProxy,
  ) {}

  // POST /api/pos/scan -> Aligned with barcode scan contract payload
  @Post('scan')
  @Roles(3) // Attendant/Groomer
  async handleBarcodeScan(
    @Request() req: any, 
    @Body() body: { barcode: string; service_request_id: string; quantity_used: number }
  ) {
    const token = req.user.access_token;
    const workerUserId = req.user.user_id; // Extracted from JWT to satisfy database non-null constraints
    const { barcode, service_request_id, quantity_used } = body;

    // STEP 1: Execute reduction via Inventory Microservice TCP
    const inventoryResult = await firstValueFrom(
      this.inventoryClient.send(
        { cmd: 'deduct_inventory' }, 
        { token, barcode, quantity_used }
      )
    );

    // STEP 2: Execute billing item insertion via Billing Microservice TCP
    const billingResult = await firstValueFrom(
      this.billingClient.send(
        { cmd: 'append_to_bill' },
        {
          token,
          service_request_id,
          item_id: inventoryResult.item_id,
          quantity: quantity_used,
          unit_price: inventoryResult.unit_price,
          scanned_by: workerUserId // Handed down to satisfy database foreign key
        }
      )
    );

    // Exact field translation to match Maxene's JSON contract properties
    return {
      success: true,
      item_name: inventoryResult.item_name,
      deducted_quantity: quantity_used,
      remaining_stock: inventoryResult.remaining_stock,
      billing: {
        bill_item_id: billingResult.billing_item_id, // Maps schema billing_item_id
        amount_added: billingResult.subtotal,       // Maps schema subtotal
        message: "Cost automatically appended to service request bill."
      }
    };
  }
}