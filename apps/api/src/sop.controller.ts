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
import {
  MarkSopCompleteResponseDto,
  ListSopCompletionsResponseDto,
} from './dto/sop/sop-responses.dto';

// Thin proxy to the QR Tracking microservice, same pattern as every other
// "ownerless feature" this session (Promotions, Facility Care, Audit Log,
// Notifications). Checklist items themselves are hardcoded in the FE
// (SOP_ITEMS) — this only persists completions.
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
}
