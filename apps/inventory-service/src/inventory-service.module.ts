import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config'; // <-- FIX: Import ConfigModule
import { InventoryServiceController } from './inventory-service.controller';
import { InventoryServiceService } from './inventory-service.service';

@Module({
  imports: [
    // FIX: Load environment variables for this microservice
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
  ],
  controllers: [InventoryServiceController],
  providers: [InventoryServiceService],
})
export class InventoryServiceModule {}
