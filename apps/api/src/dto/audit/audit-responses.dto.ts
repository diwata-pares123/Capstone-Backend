import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Replaces Capstone-Frontend's utils/auditLog.js (localStorage, seeded
// with hardcoded demo entries). endpoint/method/status_code pass through
// raw — the frontend maps those into a human-readable action label itself
// (same split as everywhere else this session: backend returns real raw
// data, frontend formats for display).
export class AuditLogRecordDto {
  @ApiProperty() id!: string;
  @ApiProperty({
    description:
      'Resolved display name, or "Guest" when the request had no authenticated user (e.g. signup, a failed login).',
  })
  actor!: string;
  @ApiProperty() endpoint!: string;
  @ApiProperty() method!: string;
  @ApiProperty() status_code!: number;
  @ApiProperty() success!: boolean;
  @ApiPropertyOptional({
    description:
      "Echoes the interceptor's source field — 'traditional-ui' today, 'ai-agent' once that caller sends the header.",
  })
  source?: string;
  @ApiProperty() timestamp!: string;
}

export class PaginationMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() page_size!: number;
  @ApiProperty() total!: number;
  @ApiProperty() total_pages!: number;
}

export class ListAuditLogResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [AuditLogRecordDto] }) data!: AuditLogRecordDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination!: PaginationMetaDto;
}
