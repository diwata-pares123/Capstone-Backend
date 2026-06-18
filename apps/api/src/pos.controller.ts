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

  @Post('scan')
  @Roles(1, 2, 3) // <-- FIX: Pinayagan na natin ang Business Owner (1), Front Desk (2), at Groomer (3)
  async handleBarcodeScan(
    @Request() req: any, 
    @Body() body: { barcode: string; service_request_id: string; quantity_used: number }
  ) {
    const token = req.user.access_token;
    const workerUserId = req.user.user_id; 
    const { barcode, service_request_id, quantity_used } = body;

    const inventoryResult = await firstValueFrom(
      this.inventoryClient.send(
        { cmd: 'deduct_inventory' }, 
        { token, barcode, quantity_used }
      )
    );

    const billingResult = await firstValueFrom(
      this.billingClient.send(
        { cmd: 'append_to_bill' },
        {
          token,
          service_request_id,
          item_id: inventoryResult.item_id,
          quantity: quantity_used,
          unit_price: inventoryResult.unit_price,
          scanned_by: workerUserId 
        }
      )
    );

    return {
      success: true,
      item_name: inventoryResult.item_name,
      deducted_quantity: quantity_used,
      remaining_stock: inventoryResult.remaining_stock,
      billing: {
        bill_item_id: billingResult.billing_item_id, 
        amount_added: billingResult.subtotal,       
        message: "Cost automatically appended to service request bill."
      }
    };
  }
}