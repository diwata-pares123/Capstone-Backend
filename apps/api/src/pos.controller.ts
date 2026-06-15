import { Controller, Post, Body, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy, RpcException } from '@nestjs/microservices';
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
  @Roles(3) // Attendant/Groomer 
  async handleBarcodeScan(@Request() req: any, @Body() body: { barcode: string; service_request_id: string; quantity_used: number }) {
    const token = req.user.access_token;
    const { barcode, service_request_id, quantity_used } = body;

    // STEP 1: Deduct from inventory via TCP [cite: 18, 21]
    const inventoryResult = await firstValueFrom(
      this.inventoryClient.send(
        { cmd: 'deduct_inventory' }, 
        { token, barcode, quantity_used }
      )
    );

    // STEP 2: Append item charge to the customer's billing record via TCP [cite: 18, 23]
    const billingResult = await firstValueFrom(
      this.billingClient.send(
        { cmd: 'append_to_bill' },
        {
          token,
          service_request_id,
          item_id: inventoryResult.item_id,
          quantity: quantity_used,
          unit_price: inventoryResult.unit_price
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
        message: 'Cost automatically appended to service request bill.'
      }
    };
  }
}