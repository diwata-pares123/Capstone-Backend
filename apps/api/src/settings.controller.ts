import {
  Controller,
  Get,
  Patch,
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
import { UpdateBusinessSettingsDto } from './dto/settings/update-business-settings.dto';
import {
  GetBusinessSettingsResponseDto,
  UpdateBusinessSettingsResponseDto,
} from './dto/settings/business-settings-responses.dto';

// GAP FIX: Business Owner's Settings -> Business tab was a static
// placeholder ("branch details, operating hours, and tax information can
// be configured here") with no backend behind it at all -- confirmed no
// table/endpoint existed anywhere. Business Owner only, matching the FE's
// own exact gating (showBusinessTab={isOwner}) -- not Manager, even though
// ManagerView renders this same settings component for both.
@ApiTags('Settings')
@ApiBearerAuth()
@Controller('settings')
@UseGuards(RolesGuard)
export class SettingsGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Get('business')
  @Roles(1)
  @ApiOperation({
    summary:
      "Get the business's own settings (branch details, operating hours, tax info)",
  })
  @ApiResponse({ status: 200, type: GetBusinessSettingsResponseDto })
  async getBusinessSettings() {
    return this.qrClient.send({ cmd: 'get_business_settings' }, {});
  }

  @Patch('business')
  @Roles(1)
  @ApiOperation({
    summary:
      "Update the business's own settings — partial update, only sent fields change",
  })
  @ApiResponse({ status: 200, type: UpdateBusinessSettingsResponseDto })
  async updateBusinessSettings(
    @Request() req: any,
    @Body() body: UpdateBusinessSettingsDto,
  ) {
    return this.qrClient.send(
      { cmd: 'update_business_settings' },
      { ...body, updatedBy: req.user.user_id },
    );
  }
}
