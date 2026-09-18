import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { ApiService, type ServiceInfo } from './api.service';

@ApiTags('Health')
@Controller()
export class ApiController {
  constructor(private readonly apiService: ApiService) {}

  @Get()
  @ApiOperation({ summary: 'Gateway service info / health check' })
  getServiceInfo(): ServiceInfo {
    return this.apiService.getServiceInfo();
  }
}
