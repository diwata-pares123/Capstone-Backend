import { Controller, Post, Get, Patch, Body, Param, UseGuards, Request, Inject, Query } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { UsageReportDto } from './dto/inventory/usage-report.dto';
import { RegisterProductDto } from './dto/inventory/register-product.dto';
import { UpdateProductDto } from './dto/inventory/update-product.dto';
import { RestockItemDto } from './dto/inventory/restock-item.dto';

@ApiTags('Inventory')
@ApiBearerAuth()
@Controller('inventory') // Updated prefix to align with contract
@UseGuards(RolesGuard)
export class InventoryGatewayController {
  constructor(@Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy) {}

  // POST /api/inventory/report/usage -> Explicitly mapped to match the exact contract
  @Post('report/usage')
  @Roles(1, 2) // Business Owner and Front Desk managers
  @ApiOperation({ summary: 'Fetch aggregated inventory deduction usage over a date range' })
  async getUsageReport(
    @Request() req: any,
    @Body() body: UsageReportDto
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
  @ApiOperation({ summary: "Fetch the full product catalog for the Stocks tab" })
  async getCatalog(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_catalog' },
      { token: req.user.access_token }
    );
  }

  @Post()
  @Roles(1)
  @ApiOperation({ summary: 'Register a new product into inventory' })
  @ApiResponse({ status: 201, description: 'Product registered successfully.' })
  async registerProduct(@Request() req: any, @Body() body: RegisterProductDto) {
    return this.inventoryClient.send(
      { cmd: 'register_product' },
      { token: req.user.access_token, ...body }
    );
  }

  // GAP FIX: previously there was no way to edit a product after creation
  // (image_urls, is_new, is_sale, sale_price, type, price, etc.)
  @Patch(':item_id')
  @Roles(1)
  @ApiOperation({ summary: 'Update an existing product (partial update)' })
  async updateProduct(@Request() req: any, @Param('item_id') itemId: string, @Body() body: UpdateProductDto) {
    return this.inventoryClient.send(
      { cmd: 'update_product' },
      { token: req.user.access_token, item_id: itemId, ...body }
    );
  }

  @Post('restock')
  @Roles(1)
  @ApiOperation({ summary: 'Add incoming stock to an existing item and log the transaction' })
  async restockItem(@Request() req: any, @Body() body: RestockItemDto) {
    return this.inventoryClient.send(
      { cmd: 'restock_item' },
      { token: req.user.access_token, ...body }
    );
  }

  @Get('low-stock')
  @Roles(1, 2)
  @ApiOperation({ summary: 'Fetch real-time low-stock alerts' })
  async getLowStockAlerts(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_low_stock' },
      { token: req.user.access_token }
    );
  }

  @Get('report')
  @Roles(1)
  @ApiOperation({ summary: 'Fetch inventory deduction report via query params' })
  @ApiQuery({ name: 'start_date', example: '2026-08-01' })
  @ApiQuery({ name: 'end_date', example: '2026-08-31' })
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
