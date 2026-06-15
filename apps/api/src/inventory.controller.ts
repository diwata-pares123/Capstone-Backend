import { Controller, Post, Get, Body, UseGuards, Request, Inject, Query } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

@Controller('inventory')
@UseGuards(RolesGuard)
export class InventoryGatewayController {
  constructor(@Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy) {}

  // =====================================
  // SPRINT 4: INVENTORY MANAGEMENT
  // =====================================

  @Get()
  @Roles(1, 2, 3) // BO, Front Desk, Groomer
  async getCatalog(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_catalog' }, 
      { token: req.user.access_token }
    );
  }

  @Post()
  @Roles(1) // Business Owner only
  async registerProduct(@Request() req: any, @Body() body: any) {
    return this.inventoryClient.send(
      { cmd: 'register_product' }, 
      { token: req.user.access_token, ...body }
    );
  }

  @Post('restock')
  @Roles(1) // Business Owner only
  async restockItem(@Request() req: any, @Body() body: { item_id: string; quantity_added: number }) {
    return this.inventoryClient.send(
      { cmd: 'restock_item' }, 
      { token: req.user.access_token, ...body }
    );
  }

  @Get('low-stock')
  @Roles(1, 2) // BO and Front Desk
  async getLowStockAlerts(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_low_stock' }, 
      { token: req.user.access_token }
    );
  }

  // [NEW TICKET] Inventory Deduction Report
  @Get('report')
  @Roles(1) // Business Owner only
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