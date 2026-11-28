import {
  Controller,
  Get,
  Patch,
  Body,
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
import { RolesGuard } from '@app/common';
import { MarkNotificationsReadDto } from './dto/notifications/mark-notifications-read.dto';
import {
  ListNotificationsResponseDto,
  MarkNotificationsReadResponseDto,
} from './dto/notifications/notification-responses.dto';

// Thin proxy to the QR Tracking microservice, same pattern as
// audit-log.controller.ts/promotions.controller.ts — the actual read/
// write lives in qr-tracking.service.ts, not here. No @Roles on these
// two: every authenticated role (including Pet Owner) has notifications,
// scoped server-side to their own audience — there's no "everyone can
// see everyone's" risk the way there is on most other endpoints.
@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(RolesGuard)
export class NotificationsGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Get()
  @ApiOperation({
    summary:
      'List your own notifications (resolved server-side from your role/account — never a client-sent audience), newest first, max 50',
  })
  @ApiQuery({ name: 'unread_only', required: false })
  @ApiResponse({ status: 200, type: ListNotificationsResponseDto })
  async listNotifications(
    @Request() req: any,
    @Query('unread_only') unreadOnly?: string,
  ) {
    return this.qrClient.send(
      { cmd: 'list_notifications' },
      {
        callerId: req.user.user_id,
        roleId: req.user.role_id,
        unreadOnly: unreadOnly === 'true',
      },
    );
  }

  @Patch('read')
  @ApiOperation({
    summary:
      'Mark your notifications read — specific IDs, or all of them if omitted',
  })
  @ApiResponse({ status: 200, type: MarkNotificationsReadResponseDto })
  async markNotificationsRead(
    @Request() req: any,
    @Body() body: MarkNotificationsReadDto,
  ) {
    return this.qrClient.send(
      { cmd: 'mark_notifications_read' },
      {
        callerId: req.user.user_id,
        roleId: req.user.role_id,
        notificationIds: body.notification_ids,
      },
    );
  }
}
