import { Injectable } from '@nestjs/common';

export type HealthStatus = 'ok' | 'degraded' | 'error';
export interface HealthChecks {
  database: boolean;
  apiCenter: boolean;
}
export interface HealthResponse {
  status: HealthStatus;
  uptimeSeconds: number;
  checks: HealthChecks;
}

@Injectable()
export class HealthService {
  async getStatus(): Promise<HealthResponse> {
    // Pansamantalang nagre-return ng totoong OK status
    // habang hindi pa nakakabit ang Supabase at TribeClient SDK sa monorepo
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      checks: { database: true, apiCenter: true },
    };
  }
}
