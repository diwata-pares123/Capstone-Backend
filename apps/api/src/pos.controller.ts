import { Controller, Post, Body, UseGuards, Request, Inject, HttpException, HttpStatus } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';
import { firstValueFrom } from 'rxjs'; // <-- Added to handle orchestration

@Controller('pos')
@UseGuards(RolesGuard)
export class PosGatewayController {
  constructor(
    @Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy,
    @Inject('BILLING_SERVICE') private readonly billingClient: ClientProxy,
  ) {}

  // =====================================
  // SPRINT 4: BARCODE SCANNER (ORCHESTRATOR)
  // =====================================
  
  @Post('scan')
  @Roles(2, 3) // Front Desk and Groomer/Attendant
  async processBarcodeScan(
    @Request() req: any,
    @Body() body: { barcode: string; service_request_id: string; quantity_used: number }
  ) {
    try {
      // STEP 1: Tell Inventory Microservice to deduct the stock
      const inventoryResponse = await firstValueFrom(
        this.inventoryClient.send(
          { cmd: 'deduct_inventory' },
          { token: req.user.access_token, barcode: body.barcode, quantity_used: body.quantity_used }
        )
      );

      // STEP 2: If inventory succeeded, tell Billing Microservice to add the charge
      // We pass the item_id and price we got from the inventory response
      const billingResponse = await firstValueFrom(
        this.billingClient.send(
          { cmd: 'append_to_bill' },
          { 
            token: req.user.access_token, 
            service_request_id: body.service_request_id,
            item_id: inventoryResponse.item_id,
            unit_price: inventoryResponse.unit_price,
            quantity: body.quantity_used,
            item_name: inventoryResponse.item_name
          }
        )
      );

      // STEP 3: Return the combined "Magic" Response to Maxene's frontend
      return {
        success: true,
        item_name: inventoryResponse.item_name,
        deducted_quantity: body.quantity_used,
        remaining_stock: inventoryResponse.remaining_stock,
        billing: billingResponse
      };

    } catch (error: any) { // <-- ADD ": any" HERE
      // If either microservice fails (e.g., out of stock), the Gateway catches it here
      throw new HttpException(error.message || 'POS Transaction Failed', HttpStatus.BAD_REQUEST);
    }
  }
}