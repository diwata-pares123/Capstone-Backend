import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  Inject,
  Query,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { UsageReportDto } from './dto/inventory/usage-report.dto';
import { RegisterProductDto } from './dto/inventory/register-product.dto';
import { UpdateProductDto } from './dto/inventory/update-product.dto';
import { RestockItemDto } from './dto/inventory/restock-item.dto';
import { DeactivateItemDto } from './dto/inventory/deactivate-item.dto';
import { CreateServiceSupplyDto } from './dto/inventory/create-service-supply.dto';
import { UpdateServiceSupplyDto } from './dto/inventory/update-service-supply.dto';
import { SavePurchaseRequestDto } from './dto/inventory/save-purchase-request.dto';
import { SaveDeliverySlipDto } from './dto/inventory/save-delivery-slip.dto';
import { SetSupplyConditionDto } from './dto/inventory/set-supply-condition.dto';
import {
  ListGroomingSuppliesResponseDto,
  GroomingSupplyResponseDto,
} from './dto/inventory/grooming-supplies-responses.dto';
import { CreateGroomingSupplyDto } from './dto/inventory/create-grooming-supply.dto';
import {
  GetCatalogResponseDto,
  RegisterProductResponseDto,
  UpdateProductResponseDto,
  RestockItemResponseDto,
  GetLowStockResponseDto,
  GetDeductionReportResponseDto,
  GetServiceSuppliesResponseDto,
  CreateServiceSupplyResponseDto,
  InventorySimpleMessageResponseDto,
  GetProjectedShortagesResponseDto,
  GetPurchaseRequestResponseDto,
  SavePurchaseRequestResponseDto,
  GetDeliverySlipResponseDto,
  SaveDeliverySlipResponseDto,
  SetItemActiveResponseDto,
} from './dto/inventory/inventory-responses.dto';

@ApiTags('Inventory')
@ApiBearerAuth()
@Controller('inventory') // Updated prefix to align with contract
@UseGuards(RolesGuard)
export class InventoryGatewayController {
  constructor(
    @Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy,
    @Inject('QR_SERVICE') private readonly qrClient: ClientProxy,
  ) {}

  // Fire-and-forget, same pattern as booking.controller.ts's private notify —
  // a notification failure should never fail the real action it's attached to.
  private notify(audience: string, title: string, body: string, link?: string) {
    this.qrClient
      .send({ cmd: 'create_notification' }, { audience, title, body, link })
      .subscribe({ error: () => {} });
  }

  // POST /api/inventory/report/usage -> Explicitly mapped to match the exact contract
  @Post('report/usage')
  @Roles(1, 2) // Business Owner and Front Desk managers
  @ApiOperation({
    summary: 'Fetch aggregated inventory deduction usage for a given month',
  })
  @ApiResponse({ status: 201, type: GetDeductionReportResponseDto })
  async getUsageReport(@Request() req: any, @Body() body: UsageReportDto) {
    // Allows token from body per the API contract, fallbacks to guard's injected token
    const jwtToken = body.token || req.user?.access_token;

    return this.inventoryClient.send(
      { cmd: 'get_deduction_report' },
      { token: jwtToken, month: body.month, year: body.year },
    );
  }

  // =====================================
  // LEGACY INVENTORY ENDPOINTS (UNTOUCHED)
  // =====================================
  @Get()
  @Roles(1, 2, 3, 5) // Business Owner, Front Desk, Attendant/Groomer, Manager — RLS already allows this read, confirmed live
  @ApiOperation({
    summary:
      'Fetch the product catalog for the Stocks tab (paginated, page 1/20 by default)',
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetCatalogResponseDto })
  async getCatalog(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_catalog' },
      { token: req.user.access_token, page, pageSize },
    );
  }

  @Post()
  @Roles(1, 5) // Business Owner, Manager — confirm_password re-verifies the caller regardless of role
  @ApiOperation({
    summary:
      "Register a new product into inventory (requires confirm_password: the caller's own account password)",
  })
  @ApiResponse({ status: 201, type: RegisterProductResponseDto })
  async registerProduct(@Request() req: any, @Body() body: RegisterProductDto) {
    return this.inventoryClient.send(
      { cmd: 'register_product' },
      { token: req.user.access_token, ...body },
    );
  }

  // GAP FIX: previously there was no way to edit a product after creation
  // (image_urls, is_new, is_sale, sale_price, type, price, etc.)
  // GAP FIX: this was @Roles(1) only — Manager couldn't edit a product at
  // all, unlike registerProduct/restockItem right above and below it,
  // which both already include Manager. Widened to match.
  @Patch(':item_id')
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: 'Update an existing product (partial update)' })
  @ApiResponse({ status: 200, type: UpdateProductResponseDto })
  async updateProduct(
    @Request() req: any,
    @Param('item_id') itemId: string,
    @Body() body: UpdateProductDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'update_product' },
      { token: req.user.access_token, item_id: itemId, ...body },
    );
  }

  @Post('restock')
  @Roles(1, 5) // Business Owner, Manager — confirm_password re-verifies the caller regardless of role
  @ApiOperation({
    summary:
      "Add incoming stock to an existing item and log the transaction (requires confirm_password: the caller's own account password)",
  })
  @ApiResponse({ status: 201, type: RestockItemResponseDto })
  async restockItem(@Request() req: any, @Body() body: RestockItemDto) {
    return this.inventoryClient.send(
      { cmd: 'restock_item' },
      { token: req.user.access_token, ...body },
    );
  }

  // GAP FIX: there was no way to retire a discontinued product at all —
  // see inventory-service.service.ts's deactivateItem for the full
  // reasoning (is_active existed but was unreachable through
  // UpdateProductDto's whitelist). Dedicated route, not a general
  // field on PATCH /inventory/:item_id, matching the same
  // deactivate/reactivate shape already used for pets and staff
  // accounts. Password-confirmed like register/restock — same
  // consequence class of write on this resource.
  @Patch(':item_id/deactivate')
  @Roles(1, 5)
  @ApiOperation({
    summary:
      "Retire a product — hides it from the public shop catalog immediately, keeps it visible in staff's own inventory view. Requires confirm_password.",
  })
  @ApiResponse({ status: 200, type: SetItemActiveResponseDto })
  deactivateItem(
    @Request() req: any,
    @Param('item_id') itemId: string,
    @Body() body: DeactivateItemDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'deactivate_item' },
      {
        token: req.user.access_token,
        item_id: itemId,
        confirm_password: body.confirm_password,
      },
    );
  }

  @Patch(':item_id/reactivate')
  @Roles(1, 5)
  @ApiOperation({
    summary:
      'Bring a previously retired product back into the public shop catalog. Requires confirm_password.',
  })
  @ApiResponse({ status: 200, type: SetItemActiveResponseDto })
  reactivateItem(
    @Request() req: any,
    @Param('item_id') itemId: string,
    @Body() body: DeactivateItemDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'reactivate_item' },
      {
        token: req.user.access_token,
        item_id: itemId,
        confirm_password: body.confirm_password,
      },
    );
  }

  // =====================================
  // PURCHASE REQUEST + DELIVERY SLIP (Front Desk Inventory tab)
  // Replaces FrontdeskInventoryPage.jsx's local-only purchaseRequest/
  // deliverySlip state — no approval gate, Front Desk manages both ends
  // itself, per explicit decision. Business Owner/Manager included too
  // since they already have broader inventory access elsewhere.
  // =====================================

  // GAP FIX: Attendant/Groomer (role 3) was never included here, even
  // though AttendantInventoryView.jsx's requestRestock() (used by both
  // roles via the isGroomer flag) calls POST directly from their own
  // Inventory tab -- confirmed live, a real role-3 token got a real 403
  // on POST. The FE swallows that failure (.catch(() => {})), so the
  // request silently never saved and never reached Frontdesk/Manager/BO's
  // Inventory pages, with zero visible error to the attendant. No
  // deliberate-exclusion reasoning exists above (the only stated reason
  // for the role set is Front Desk ownership + BO/Manager's existing
  // broader access) -- role 3 simply wasn't in scope when this was built,
  // same class of gap as the SOP checklist endpoints widened earlier.
  // GET and DELETE widened too for the same reason POST was: confirmed via
  // the FE source that Attendant/Groomer don't currently call either one
  // directly (GET: nobody calls it standalone, the request status comes
  // embedded in the inventory list fetch instead; DELETE: only
  // FrontdeskInventoryPage.jsx calls it) -- but gating them differently
  // from POST would silently break the moment either view starts calling
  // them, for no benefit today.
  @Get(':item_id/purchase-request')
  @Roles(1, 2, 3, 5)
  @ApiOperation({ summary: "Fetch an item's current purchase request, if any" })
  @ApiResponse({ status: 200, type: GetPurchaseRequestResponseDto })
  getPurchaseRequest(@Request() req: any, @Param('item_id') itemId: string) {
    return this.inventoryClient.send(
      { cmd: 'get_purchase_request' },
      { token: req.user.access_token, itemId },
    );
  }

  @Post(':item_id/purchase-request')
  @Roles(1, 2, 3, 5)
  @ApiOperation({
    summary:
      "Create or replace an item's purchase request (one active request per item)",
  })
  @ApiResponse({ status: 201, type: SavePurchaseRequestResponseDto })
  async savePurchaseRequest(
    @Request() req: any,
    @Param('item_id') itemId: string,
    @Body() body: SavePurchaseRequestDto,
  ) {
    const result: any = await firstValueFrom(
      this.inventoryClient.send(
        { cmd: 'save_purchase_request' },
        { token: req.user.access_token, itemId, ...body },
      ),
    );
    if (result?.created) {
      // Only on a genuinely new request, not a re-edit — matches the FE's
      // own prior "not an edit" check. Caller's own role is excluded from
      // its own audience label so Front Desk/Manager/Business Owner don't
      // get notified about a request they themselves just filed.
      const callerAudience: Record<number, string> = {
        1: 'bussowner',
        2: 'frontdesk',
        5: 'manager',
      };
      const audiences = ['frontdesk', 'manager', 'bussowner'].filter(
        (a) => a !== callerAudience[req.user.role_id],
      );
      audiences.forEach((audience) =>
        this.notify(
          audience,
          'New purchase request',
          `${body.requested_by} requested ${body.quantity_requested} unit(s) of inventory item ${itemId}.`,
          'Inventory',
        ),
      );
    }
    return result;
  }

  @Delete(':item_id/purchase-request')
  @Roles(1, 2, 3, 5)
  @ApiOperation({ summary: "Clear an item's purchase request" })
  @ApiResponse({ status: 200, type: InventorySimpleMessageResponseDto })
  clearPurchaseRequest(@Request() req: any, @Param('item_id') itemId: string) {
    return this.inventoryClient.send(
      { cmd: 'clear_purchase_request' },
      { token: req.user.access_token, itemId },
    );
  }

  @Get(':item_id/delivery')
  @Roles(1, 2, 5)
  @ApiOperation({ summary: "Fetch an item's current delivery slip, if any" })
  @ApiResponse({ status: 200, type: GetDeliverySlipResponseDto })
  getDeliverySlip(@Request() req: any, @Param('item_id') itemId: string) {
    return this.inventoryClient.send(
      { cmd: 'get_delivery_slip' },
      { token: req.user.access_token, itemId },
    );
  }

  @Post(':item_id/delivery')
  @Roles(1, 2, 5)
  @ApiOperation({
    summary:
      "Create or revise an item's delivery slip (one active delivery per item). Stock moves by the delta against the previously recorded quantity, not the raw value. Saving as 'Received' auto-fulfills a matching open purchase request on the same item.",
  })
  @ApiResponse({ status: 201, type: SaveDeliverySlipResponseDto })
  saveDeliverySlip(
    @Request() req: any,
    @Param('item_id') itemId: string,
    @Body() body: SaveDeliverySlipDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'save_delivery_slip' },
      { token: req.user.access_token, itemId, ...body },
    );
  }

  @Delete(':item_id/delivery')
  @Roles(1, 2, 5)
  @ApiOperation({
    summary:
      "Clear an item's delivery slip (does not reverse stock — matches the existing FE behavior)",
  })
  @ApiResponse({ status: 200, type: InventorySimpleMessageResponseDto })
  clearDeliverySlip(@Request() req: any, @Param('item_id') itemId: string) {
    return this.inventoryClient.send(
      { cmd: 'clear_delivery_slip' },
      { token: req.user.access_token, itemId },
    );
  }

  @Get('low-stock')
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager — matches every other inventory-read/write route's role set (e.g. clearDeliverySlip above); Manager was missing here only.
  @ApiOperation({ summary: 'Fetch real-time low-stock alerts' })
  @ApiResponse({ status: 200, type: GetLowStockResponseDto })
  async getLowStockAlerts(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_low_stock' },
      { token: req.user.access_token },
    );
  }

  @Get('report')
  @Roles(1)
  @ApiOperation({
    summary:
      'Fetch inventory deduction report for a given month via query params',
  })
  @ApiQuery({ name: 'month', example: '08' })
  @ApiQuery({ name: 'year', example: '2026' })
  @ApiResponse({ status: 200, type: GetDeductionReportResponseDto })
  async getDeductionReport(
    @Request() req: any,
    @Query('month') month: string,
    @Query('year') year: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_deduction_report' },
      { token: req.user.access_token, month, year },
    );
  }

  // =====================================
  // GAP FIX: Service-type-supply mapping (Business Owner only) — defines
  // which inventory items a service type consumes and how many bookings
  // one unit lasts. Powers the predictive shortage projection below.
  // =====================================
  @Get('service-supplies')
  @Roles(1)
  @ApiOperation({ summary: 'List all service-type-to-supply mappings' })
  @ApiResponse({ status: 200, type: GetServiceSuppliesResponseDto })
  async getServiceSupplies(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_service_supplies' },
      { token: req.user.access_token },
    );
  }

  @Post('service-supplies')
  @Roles(1)
  @ApiOperation({ summary: 'Define a new service-type-to-supply mapping' })
  @ApiResponse({ status: 201, type: CreateServiceSupplyResponseDto })
  async createServiceSupply(
    @Request() req: any,
    @Body() body: CreateServiceSupplyDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'create_service_supply' },
      { token: req.user.access_token, ...body },
    );
  }

  @Patch('service-supplies/:mapping_id')
  @Roles(1)
  @ApiOperation({ summary: "Update a mapping's uses_per_item" })
  @ApiResponse({ status: 200, type: InventorySimpleMessageResponseDto })
  async updateServiceSupply(
    @Request() req: any,
    @Param('mapping_id') mappingId: string,
    @Body() body: UpdateServiceSupplyDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'update_service_supply' },
      { token: req.user.access_token, mapping_id: mappingId, ...body },
    );
  }

  @Delete('service-supplies/:mapping_id')
  @Roles(1)
  @ApiOperation({ summary: 'Remove a service-type-to-supply mapping' })
  @ApiResponse({ status: 200, type: InventorySimpleMessageResponseDto })
  async deleteServiceSupply(
    @Request() req: any,
    @Param('mapping_id') mappingId: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'delete_service_supply' },
      { token: req.user.access_token, mapping_id: mappingId },
    );
  }

  // =====================================
  // GAP FIX: Predictive stock projection — flags items likely to run
  // short based on upcoming booking demand, instead of only reacting
  // once current stock crosses the fixed low_stock_threshold.
  // =====================================
  @Get('projected-shortages')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      'Project which items are likely to run short based on upcoming booking demand',
  })
  @ApiQuery({ name: 'lookahead_days', required: false, example: 7 })
  @ApiResponse({ status: 200, type: GetProjectedShortagesResponseDto })
  async getProjectedShortages(
    @Request() req: any,
    @Query('lookahead_days') lookaheadDays?: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_projected_shortages' },
      {
        token: req.user.access_token,
        lookaheadDays: lookaheadDays ? Number(lookaheadDays) : undefined,
      },
    );
  }

  // =====================================
  // GROOMING SUPPLIES (Attendant/Groomer's own consumables + equipment —
  // never sold, completely separate from the real shop catalog above).
  // Attendant/Groomer read+write; Front Desk/Manager/BO read-only
  // oversight, same split as SOP checklist.
  // =====================================
  @Get('grooming-supplies')
  @Roles(1, 2, 3, 5)
  @ApiOperation({
    summary: "List the Attendant/Groomer's own consumables and equipment",
  })
  @ApiResponse({ status: 200, type: ListGroomingSuppliesResponseDto })
  async listGroomingSupplies() {
    return this.inventoryClient.send({ cmd: 'list_grooming_supplies' }, {});
  }

  // GAP FIX: no way existed to add a new consumable/equipment record at
  // all — Manager/BO only, since Attendant/Groomer use/report on supplies
  // that are already catalogued, they don't stock the catalog itself.
  @Post('grooming-supplies')
  @Roles(1, 5)
  @ApiOperation({
    summary: 'Add a new grooming consumable or equipment record to the catalog',
  })
  @ApiResponse({ status: 201, type: GroomingSupplyResponseDto })
  async createGroomingSupply(@Body() body: CreateGroomingSupplyDto) {
    return this.inventoryClient.send(
      { cmd: 'create_grooming_supply' },
      {
        kind: body.kind,
        name: body.name,
        unit: body.unit,
        stock: body.stock,
        lowStockThreshold: body.low_stock_threshold,
        condition: body.condition,
      },
    );
  }

  @Patch('grooming-supplies/:supply_id/use')
  @Roles(3)
  @ApiOperation({
    summary: 'Use one unit of a consumable (decrements stock by 1)',
  })
  @ApiResponse({ status: 200, type: GroomingSupplyResponseDto })
  async useGroomingSupply(@Param('supply_id') supplyId: string) {
    return this.inventoryClient.send(
      { cmd: 'use_grooming_supply' },
      { supplyId },
    );
  }

  @Patch('grooming-supplies/:supply_id/request-restock')
  @Roles(3)
  @ApiOperation({ summary: 'Flag a consumable as needing restock' })
  @ApiResponse({ status: 200, type: GroomingSupplyResponseDto })
  async requestGroomingRestock(
    @Request() req: any,
    @Param('supply_id') supplyId: string,
  ) {
    const result: any = await firstValueFrom(
      this.inventoryClient.send(
        { cmd: 'request_grooming_restock' },
        { supplyId, requestedBy: req.user.user_id },
      ),
    );
    // Role-3 (Attendant/Groomer) only, per the route's own @Roles — no
    // caller-audience exclusion needed, they're never in this list.
    ['frontdesk', 'manager', 'bussowner'].forEach((audience) =>
      this.notify(
        audience,
        'Restock requested',
        `A restock was requested for ${result?.data?.name || 'a grooming supply'}.`,
        'Inventory',
      ),
    );
    return result;
  }

  @Patch('grooming-supplies/:supply_id/condition')
  @Roles(3)
  @ApiOperation({ summary: "Update a piece of equipment's condition" })
  @ApiResponse({ status: 200, type: GroomingSupplyResponseDto })
  async setGroomingSupplyCondition(
    @Param('supply_id') supplyId: string,
    @Body() body: SetSupplyConditionDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'set_grooming_supply_condition' },
      { supplyId, condition: body.condition },
    );
  }
}
