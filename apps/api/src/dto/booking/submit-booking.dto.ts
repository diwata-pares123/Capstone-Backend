import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsString, Min } from 'class-validator';

export class SubmitBookingDto {
  @ApiProperty({ example: 'f037857e-0dd2-4306-842b-dce9f527c408' })
  @IsString()
  @IsNotEmpty()
  pet_id!: string;

  @ApiProperty({ example: 'grooming', description: 'grooming | boarding | daycare | training | vet_consultations | essentials' })
  @IsString()
  @IsNotEmpty()
  service_type!: string;

  @ApiProperty({ example: '2026-06-20' })
  @IsString()
  @IsNotEmpty()
  booking_date!: string;

  @ApiProperty({ example: '09:00' })
  @IsString()
  @IsNotEmpty()
  time_slot!: string;

  // GAP FIX: the real computed total (base price + every add-on
  // selected), from the frontend's own pricing config at submission
  // time — the backend has no mirror of that pricing table yet, so this
  // is trusted from the client for now, same as it was implicitly
  // trusted before (just never persisted). amount_due_now is NOT
  // accepted here — it's a fixed reservation fee the backend sets
  // itself (never varies per booking), not something the client should
  // control.
  @ApiProperty({ example: 850.0, description: 'The real computed total for this booking (base price + add-ons).' })
  @IsNumber()
  @Min(0.01)
  total_price!: number;
}
