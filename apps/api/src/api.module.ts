// apps/api/src/api.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ApiController } from './api.controller';
import { QrGatewayController } from './qr-tracking.controller';
import { BookingGatewayController } from './booking.controller';
import { ApiService } from './api.service';
import { AuthModule } from './auth/auth.module';

// FIX: Imported the exact Gateway class names from the correct paths
import { InventoryGatewayController } from './inventory.controller';
import { BillingGatewayController } from './billing.controller';
import { PosGatewayController } from './pos.controller';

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
      // FIX: Added your new Sprint 4 Microservices here so the Gateway can route to them!
      { name: 'INVENTORY_SERVICE', transport: Transport.TCP, options: { host: '127.0.0.1', port: 3003 } },
      { name: 'BILLING_SERVICE', transport: Transport.TCP, options: { host: '127.0.0.1', port: 3004 } },
    ]),
  ],
  controllers: [
    ApiController, 
    QrGatewayController, 
    BookingGatewayController, 
    InventoryGatewayController, // FIX: Updated class name
    BillingGatewayController,   // FIX: Updated class name
    PosGatewayController        // FIX: Updated class name
  ],
  providers: [ApiService],
})
export class ApiModule {}