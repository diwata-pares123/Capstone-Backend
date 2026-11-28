// apps/api/src/api.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CacheModule } from '@nestjs/cache-manager';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { CustomThrottlerGuard } from './guards/custom-throttler.guard';
import { ApiController } from './api.controller';
import { QrGatewayController } from './qr-tracking.controller';
import {
  BookingGatewayController,
  BookingPublicGatewayController,
} from './booking.controller';
import { FacilityGatewayController } from './facility.controller';
import { PromotionsGatewayController } from './promotions.controller';
import { AuditLogController } from './audit-log.controller';
import { StaffController } from './staff.controller';
import { PublicGatewayController } from './public.controller';
import { SuppliesGatewayController } from './supplies.controller';
import { ApiService } from './api.service';
import { AuthModule } from './auth/auth.module';

// FIX: Imported the exact Gateway class names from the correct paths
import { InventoryGatewayController } from './inventory.controller';
import { BillingGatewayController } from './billing.controller';
import { PosGatewayController } from './pos.controller';
import { ShopGatewayController } from './shop.controller';
import { PaymentsGatewayController } from './payments.controller';
import { NotificationsGatewayController } from './notifications.controller';
import { SopGatewayController } from './sop.controller';
import { InquiriesGatewayController } from './inquiries.controller';
import { ReportsGatewayController } from './reports.controller';
import { MarketingGatewayController } from './marketing.controller';
import { CashTallyGatewayController } from './cash-tally.controller';
import { PetCareGatewayController } from './pet-care.controller';
import { SettingsGatewayController } from './settings.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
      cache: true,
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000, // 1 minute window
        limit: 100, // 100 requests per window per tracked key
      },
    ]),
    // GAP FIX: in-memory caching, TTL-only (no explicit invalidation) — per
    // business decision. Redis deliberately not used: this project runs a
    // single instance of each service, so Redis's real benefit (a cache
    // shared across multiple instances) wouldn't apply here; reviving it
    // would add operational weight without real value at this scale.
    // Applied only to the public shop catalog (see shop.controller.ts) —
    // checkout already re-validates real stock live, so a stale cached
    // catalog page can never cause an actual oversell, only show a browsing
    // customer a number up to 60s old.
    CacheModule.register({ ttl: 60000 }),
    AuthModule,
    ClientsModule.register([
      {
        name: 'QR_SERVICE',
        transport: Transport.TCP,
        options: {
          host: process.env.QR_SERVICE_HOST || '127.0.0.1',
          port: 3002,
        },
      },
      {
        name: 'BOOKING_SERVICE',
        transport: Transport.TCP,
        options: {
          host: process.env.BOOKING_SERVICE_HOST || '127.0.0.1',
          port: 3001,
        },
      },
      // FIX: Now uses environment variables so Docker can route the traffic correctly!
      {
        name: 'INVENTORY_SERVICE',
        transport: Transport.TCP,
        options: {
          host: process.env.INVENTORY_SERVICE_HOST || '127.0.0.1',
          port: 3003,
        },
      },
      {
        name: 'BILLING_SERVICE',
        transport: Transport.TCP,
        options: {
          host: process.env.BILLING_SERVICE_HOST || '127.0.0.1',
          port: 3004,
        },
      },
    ]),
  ],
  controllers: [
    ApiController,
    QrGatewayController,
    BookingGatewayController,
    BookingPublicGatewayController,
    FacilityGatewayController,
    PromotionsGatewayController,
    AuditLogController,
    StaffController,
    PublicGatewayController,
    SuppliesGatewayController,
    InventoryGatewayController, // FIX: Updated class name
    BillingGatewayController, // FIX: Updated class name
    PosGatewayController, // FIX: Updated class name
    ShopGatewayController,
    PaymentsGatewayController,
    NotificationsGatewayController,
    SopGatewayController,
    InquiriesGatewayController,
    ReportsGatewayController,
    MarketingGatewayController,
    CashTallyGatewayController,
    PetCareGatewayController,
    SettingsGatewayController,
  ],
  providers: [
    ApiService,
    { provide: APP_GUARD, useClass: CustomThrottlerGuard },
  ],
})
export class ApiModule {}
