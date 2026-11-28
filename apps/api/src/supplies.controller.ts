import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  Param,
  UseGuards,
  Request,
  Inject,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import {
  LogWaterChangeDto,
  CreateGuestItemDto,
  MoveGuestItemDto,
} from './dto/supplies/log-water-change.dto';
import {
  GetWaterSupplyResponseDto,
  LogWaterChangeResponseDto,
  ListGuestItemsResponseDto,
  SaveGuestItemResponseDto,
} from './dto/supplies/supplies-responses.dto';

// Attendant/Groomer "Supplies" tab — distilled water tracking + lendable
// guest items (toys, leashes, beds). Neither fits the existing
// inventory.inventory catalog model (single stock_quantity per product),
// so these are separate tables owned by the same Inventory microservice
// (see db/11_attendant_supplies.sql), proxied the same thin way as
// inventory.controller.ts — no business logic here.
@ApiTags('Supplies')
@ApiBearerAuth()
@Controller('supplies')
@UseGuards(RolesGuard)
export class SuppliesGatewayController {
  constructor(
    @Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy,
  ) {}

  @Get('water')
  @Roles(1, 3, 5) // Business Owner, Attendant/Groomer, Manager
  @ApiOperation({
    summary:
      'Get the current distilled water level + recent usage/delivery log',
  })
  @ApiResponse({ status: 200, type: GetWaterSupplyResponseDto })
  async getWaterSupply(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_water_supply' },
      { token: req.user.access_token },
    );
  }

  @Patch('water')
  @Roles(1, 3, 5) // Business Owner, Attendant/Groomer, Manager
  @ApiOperation({
    summary:
      'Log a water usage or delivery change (positive = refill, negative = usage)',
  })
  @ApiResponse({ status: 200, type: LogWaterChangeResponseDto })
  async logWaterChange(@Request() req: any, @Body() body: LogWaterChangeDto) {
    return this.inventoryClient.send(
      { cmd: 'log_water_change' },
      { token: req.user.access_token, change: body.change, note: body.note },
    );
  }

  @Get('guest-items')
  @Roles(1, 3, 5) // Business Owner, Attendant/Groomer, Manager
  @ApiOperation({
    summary:
      'List lendable guest items (toys, leashes, beds) with per-state unit counts',
  })
  @ApiResponse({ status: 200, type: ListGuestItemsResponseDto })
  async getGuestItems(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_guest_items' },
      { token: req.user.access_token },
    );
  }

  @Post('guest-items')
  @Roles(1, 5) // Business Owner, Manager — defining a new item type, not a day-to-day staff action
  @ApiOperation({ summary: 'Define a new lendable guest item type' })
  @ApiResponse({ status: 201, type: SaveGuestItemResponseDto })
  async createGuestItem(@Request() req: any, @Body() body: CreateGuestItemDto) {
    return this.inventoryClient.send(
      { cmd: 'create_guest_item' },
      {
        token: req.user.access_token,
        name: body.name,
        category: body.category,
        available: body.available,
      },
    );
  }

  @Post('guest-items/:item_id/move')
  @Roles(1, 3, 5) // Business Owner, Attendant/Groomer, Manager
  @ApiOperation({
    summary:
      'Move unit(s) of a guest item between states (lend out / return / clean / report damage)',
  })
  @ApiResponse({ status: 200, type: SaveGuestItemResponseDto })
  async moveGuestItemUnit(
    @Request() req: any,
    @Param('item_id') itemId: string,
    @Body() body: MoveGuestItemDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'move_guest_item_unit' },
      {
        token: req.user.access_token,
        itemId,
        from: body.from,
        to: body.to,
        quantity: body.quantity,
      },
    );
  }
}
