// apps/api/src/api.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ApiController } from './api.controller';
import { QrGatewayController } from './qr-tracking.controller';
import { BookingGatewayController } from './booking.controller';
import { ApiService } from './api.service';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { InventoryController } from './inventory/inventory.controller';
import { InventoryController } from './inventory.controller';
import { BillingController } from './billing.controller';
import { PosController } from './pos.controller';
// Notice we completely removed the HealthModule from this file

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
      cache: true,
    }),
    AuthModule,
    ClientsModule.register([
      { name: 'QR_SERVICE', transport: Transport.TCP, options: { host: '127.0.0.1', port: 3002 } },
      { name: 'BOOKING_SERVICE', transport: Transport.TCP, options: { host: '127.0.0.1', port: 3001 } },
    ]),
    HealthModule,
  ],
  controllers: [ApiController, QrGatewayController, BookingGatewayController, InventoryController, BillingController, PosController],
  providers: [ApiService],
})
export class ApiModule {}