import { Controller, Post, Get, Body, UseGuards, Request, Inject, Query } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller('inventory')
@UseGuards(RolesGuard)
export class InventoryGatewayController {
  constructor(@Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy) {}

  // GET /api/inventory -> Aligned with contract catalog fetch
  @Get()
  @Roles(1, 2, 3) 
  async getCatalog(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_catalog' }, 
      { token: req.user.access_token }
    );
  }

  // POST /api/inventory -> Aligned with contract payload: { barcode, item_name, category, stock_quantity, reorder_level, unit_price }
  @Post()
  @Roles(1) 
  async registerProduct(@Request() req: any, @Body() body: any) {
    return this.inventoryClient.send(
      { cmd: 'register_product' }, 
      { token: req.user.access_token, ...body }
    );
  }

  // POST /api/inventory/restock -> Aligned with contract payload: { item_id, quantity_added }
  @Post('restock')
  @Roles(1) 
  async restockItem(@Request() req: any, @Body() body: { item_id: string; quantity_added: number }) {
    return this.inventoryClient.send(
      { cmd: 'restock_item' }, 
      { token: req.user.access_token, ...body }
    );
  }

  // GET /api/inventory/low-stock -> Aligned with stock_quantity <= reorder_level check
  @Get('low-stock')
  @Roles(1, 2) 
  async getLowStockAlerts(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_low_stock' }, 
      { token: req.user.access_token }
    );
  }

  // GET /api/inventory/report -> Aligned with ticket requirements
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