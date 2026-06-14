import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config'; // <-- 1. Import ConfigModule
import { BookingController } from './booking.controller';
import { BookingService } from './booking.service';

@Module({
  imports: [
    // 2. Add this so the microservice reads your root .env file
    ConfigModule.forRoot({ isGlobal: true }), 
  ],
  controllers: [BookingController],
  providers: [BookingService],
})
export class BookingModule {}