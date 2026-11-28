import { Controller, Get, UseGuards, Query, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { ListAuditLogResponseDto } from './dto/audit/audit-responses.dto';

// Thin proxy to the QR Tracking microservice, same pattern as
// facility.controller.ts/promotions.controller.ts — the actual read
// lives in qr-tracking.service.ts now, not here.
@ApiTags('Audit Log')
@ApiBearerAuth()
@Controller('audit-log')
@UseGuards(RolesGuard)
export class AuditLogController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Get()
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({
    summary:
      'List the audit trail (every mutating request), paginated, newest first',
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: ListAuditLogResponseDto })
  async listAuditLog(
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.qrClient.send({ cmd: 'list_audit_log' }, { page, pageSize });
  }
}
