import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config'; // <-- FIX: Import ConfigModule
import { BillingServiceController } from './billing-service.controller';
import { BillingServiceService } from './billing-service.service';

@Module({
  imports: [
    // FIX: Load environment variables for this microservice
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
  ],
  controllers: [BillingServiceController],
  providers: [BillingServiceService],
})
export class BillingServiceModule {}
