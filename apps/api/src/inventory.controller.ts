import { Controller, Post, Get, Patch, Body, Param, UseGuards, Request, Inject, Query } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller('inventory') // Updated prefix to align with contract
@UseGuards(RolesGuard)
export class InventoryGatewayController {
  constructor(@Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy) {}

  // POST /api/inventory/report/usage -> Explicitly mapped to match the exact contract
  @Post('report/usage')
  @Roles(1, 2) // Business Owner and Front Desk managers
  async getUsageReport(
    @Request() req: any,
    @Body() body: { start_date: string; end_date: string; token?: string }
  ) {
    // Allows token from body per the API contract, fallbacks to guard's injected token
    const jwtToken = body.token || req.user?.access_token; 
    
    return this.inventoryClient.send(
      { cmd: 'get_deduction_report' },
      { token: jwtToken, startDate: body.start_date, endDate: body.end_date }
    );
  }

  // =====================================
  // LEGACY INVENTORY ENDPOINTS (UNTOUCHED)
  // =====================================
  @Get()
  @Roles(1, 2, 3)
  async getCatalog(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_catalog' },
      { token: req.user.access_token }
    );
  }

  @Post()
  @Roles(1)
  async registerProduct(@Request() req: any, @Body() body: any) {
    return this.inventoryClient.send(
      { cmd: 'register_product' },
      { token: req.user.access_token, ...body }
    );
  }

  // GAP FIX: previously there was no way to edit a product after creation
  // (image_urls, is_new, is_sale, sale_price, type, price, etc.)
  @Patch(':item_id')
  @Roles(1)
  async updateProduct(@Request() req: any, @Param('item_id') itemId: string, @Body() body: any) {
    return this.inventoryClient.send(
      { cmd: 'update_product' },
      { token: req.user.access_token, item_id: itemId, ...body }
    );
  }

  @Post('restock')
  @Roles(1)
  async restockItem(@Request() req: any, @Body() body: { item_id: string; quantity_added: number }) {
    return this.inventoryClient.send(
      { cmd: 'restock_item' },
      { token: req.user.access_token, ...body }
    );
  }

  @Get('low-stock')
  @Roles(1, 2)
  async getLowStockAlerts(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_low_stock' },
      { token: req.user.access_token }
    );
  }

  @Get('report')
  @Roles(1)
  async getDeductionReport(
    @Request() req: any,
    @Query('start_date') startDate: string,
    @Query('end_date') endDate: string
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_deduction_report' },
      { token: req.user.access_token, startDate, endDate }
    );
  }
}