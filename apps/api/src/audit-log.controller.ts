import { Controller, Get, UseGuards, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { AuditLogService } from './audit-log.service';
import { ListAuditLogResponseDto } from './dto/audit/audit-responses.dto';

@ApiTags('Audit Log')
@ApiBearerAuth()
@Controller('audit-log')
@UseGuards(RolesGuard)
export class AuditLogController {
  constructor(private readonly auditLogService: AuditLogService) {}

  @Get()
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: 'List the audit trail (every mutating request), paginated, newest first' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: ListAuditLogResponseDto })
  async listAuditLog(@Query('page') page?: string, @Query('page_size') pageSize?: string) {
    return this.auditLogService.listAuditLog(page, pageSize);
  }
}
