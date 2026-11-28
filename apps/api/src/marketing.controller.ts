import {
  Controller,
  Post,
  Patch,
  Delete,
  Get,
  Param,
  Body,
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
import { MarketingEntryDto } from './dto/marketing/marketing-entry.dto';
import { UpdateMarketingEntryDto } from './dto/marketing/update-marketing-entry.dto';
import {
  ListMarketingCalendarResponseDto,
  SaveMarketingEntryResponseDto,
  DeleteMarketingEntryResponseDto,
} from './dto/marketing/marketing-responses.dto';

// Thin proxy to the QR Tracking microservice, same "ownerless feature"
// pattern as Promotions — same marketing schema, this is a content
// calendar rather than live storefront promos. Manager full CRUD,
// Business Owner read-only, matching the FE's own canEdit={!isOwner}
// split exactly (ManagerView.jsx).
@ApiTags('Marketing Calendar')
@ApiBearerAuth()
@Controller('marketing/calendar')
@UseGuards(RolesGuard)
export class MarketingGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Get()
  @Roles(1, 5) // Business Owner (read-only), Manager
  @ApiOperation({ summary: 'List the marketing content calendar' })
  @ApiResponse({ status: 200, type: ListMarketingCalendarResponseDto })
  async listMarketingCalendar() {
    return this.qrClient.send({ cmd: 'list_marketing_calendar' }, {});
  }

  @Post()
  @Roles(5) // Manager only — Business Owner is read-only
  @ApiOperation({ summary: 'Add a content calendar entry' })
  @ApiResponse({ status: 201, type: SaveMarketingEntryResponseDto })
  async createMarketingEntry(
    @Request() req: any,
    @Body() body: MarketingEntryDto,
  ) {
    return this.qrClient.send(
      { cmd: 'create_marketing_entry' },
      { createdBy: req.user.user_id, ...body },
    );
  }

  @Patch(':entry_id')
  @Roles(5)
  @ApiOperation({ summary: 'Update a content calendar entry' })
  @ApiResponse({ status: 200, type: SaveMarketingEntryResponseDto })
  async updateMarketingEntry(
    @Param('entry_id') entryId: string,
    @Body() body: UpdateMarketingEntryDto,
  ) {
    return this.qrClient.send(
      { cmd: 'update_marketing_entry' },
      { entryId, ...body },
    );
  }

  @Delete(':entry_id')
  @Roles(5)
  @ApiOperation({ summary: 'Delete a content calendar entry' })
  @ApiResponse({ status: 200, type: DeleteMarketingEntryResponseDto })
  async deleteMarketingEntry(@Param('entry_id') entryId: string) {
    return this.qrClient.send({ cmd: 'delete_marketing_entry' }, { entryId });
  }
}
