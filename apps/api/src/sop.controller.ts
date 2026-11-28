import {
  Controller,
  Patch,
  Delete,
  Get,
  Body,
  Param,
  Query,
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
  ApiQuery,
} from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { MarkSopCompleteDto } from './dto/sop/mark-sop-complete.dto';
import { CreateSopItemDto } from './dto/sop/create-sop-item.dto';
import { UpdateSopItemDto } from './dto/sop/update-sop-item.dto';
import {
  MarkSopCompleteResponseDto,
  ListSopCompletionsResponseDto,
  ListSopItemsResponseDto,
  SopItemResponseDto,
} from './dto/sop/sop-responses.dto';

// Thin proxy to the QR Tracking microservice, same pattern as every other
// "ownerless feature" this session (Promotions, Facility Care, Audit Log,
// Notifications).
//
// GAP FIX: checklist items themselves used to be hardcoded in the FE
// (SOP_ITEMS) with no backing resource -- Manager/Business Owner now have
// real add/edit/remove endpoints below; completions (marking an item done)
// are unchanged.
@ApiTags('SOP Checklist')
@ApiBearerAuth()
@Controller('sop')
@UseGuards(RolesGuard)
export class SopGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Patch(':item_id/complete')
  @Roles(2, 3)
  @ApiOperation({
    summary:
      'Mark a checklist item complete for a date (defaults to today). Re-marking an already-completed item is a no-op.',
  })
  @ApiQuery({ name: 'date', required: false })
  @ApiResponse({ status: 200, type: MarkSopCompleteResponseDto })
  async markComplete(
    @Request() req: any,
    @Param('item_id') itemId: string,
    @Query('date') date?: string,
  ) {
    return this.qrClient.send(
      { cmd: 'mark_sop_complete' },
      { completedBy: req.user.user_id, itemId, date },
    );
  }

  @Delete(':item_id/complete')
  @Roles(2, 3)
  @ApiOperation({
    summary: 'Unmark a checklist item for a date (defaults to today).',
  })
  @ApiQuery({ name: 'date', required: false })
  @ApiResponse({ status: 200 })
  async unmarkComplete(
    @Param('item_id') itemId: string,
    @Query('date') date?: string,
  ) {
    return this.qrClient.send({ cmd: 'unmark_sop_complete' }, { itemId, date });
  }

  @Get('completions')
  @Roles(1, 2, 3, 5)
  @ApiOperation({
    summary:
      'List completions for a date (defaults to today) — staff see their own checklist state, Manager/BO get compliance oversight.',
  })
  @ApiQuery({ name: 'date', required: false })
  @ApiResponse({ status: 200, type: ListSopCompletionsResponseDto })
  async listCompletions(@Query('date') date?: string) {
    return this.qrClient.send({ cmd: 'list_sop_completions' }, { date });
  }

  // "items" as a literal before any wildcard segment, distinct in shape
  // from /:item_id/complete above (wildcard first) -- no route-order
  // ambiguity between the two per this project's own routing gotcha.
  @Get('items')
  @Roles(1, 2, 3, 5)
  @ApiOperation({
    summary:
      "List checklist tasks, optionally filtered by role. Staff need this for their own checklist; Manager/BO for compliance oversight and editing.",
  })
  @ApiQuery({ name: 'role', required: false, enum: ['frontdesk', 'pet_attendant', 'pet_groomer'] })
  @ApiResponse({ status: 200, type: ListSopItemsResponseDto })
  async listItems(@Query('role') role?: string) {
    return this.qrClient.send({ cmd: 'list_sop_items' }, { role });
  }

  @Patch('items')
  @Roles(1, 5)
  @ApiOperation({ summary: 'Add a new checklist task. Manager/Business Owner only.' })
  @ApiResponse({ status: 200, type: SopItemResponseDto })
  async createItem(@Body() body: CreateSopItemDto) {
    return this.qrClient.send({ cmd: 'create_sop_item' }, body);
  }

  @Patch('items/:item_id')
  @Roles(1, 5)
  @ApiOperation({ summary: 'Edit an existing checklist task. Manager/Business Owner only.' })
  @ApiResponse({ status: 200, type: SopItemResponseDto })
  async updateItem(
    @Param('item_id') itemId: string,
    @Body() body: UpdateSopItemDto,
  ) {
    return this.qrClient.send(
      { cmd: 'update_sop_item' },
      { itemId, ...body },
    );
  }

  @Delete('items/:item_id')
  @Roles(1, 5)
  @ApiOperation({
    summary:
      'Remove a checklist task (soft-delete — past compliance history keeps showing it). Manager/Business Owner only.',
  })
  @ApiResponse({ status: 200 })
  async deactivateItem(@Param('item_id') itemId: string) {
    return this.qrClient.send({ cmd: 'deactivate_sop_item' }, { itemId });
  }
}
