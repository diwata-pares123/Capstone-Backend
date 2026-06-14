import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common';

@Injectable()
export class BookingService {
  
  async createDigitalWaiver(payload: {
    token: string;
    ownerId: string;
    bookingId: string;
    petId: string;
    waiverContent: string;
    signatureData: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    // Save waiver straight to Candice's booking.waivers table
    const { data, error } = await client
      .schema('booking')
      .from('waivers')
      .insert({
        booking_id: payload.bookingId,
        pet_id: payload.petId,
        owner_id: payload.ownerId, // <-- Added this missing line!
        waiver_content: payload.waiverContent,
        signature_data: payload.signatureData,
        signed_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      console.error('🔥 Waiver Database Error:', error.message);
      throw new RpcException(error.message);
    }

    return {
      success: true,
      statusCode: 201,
      message: 'Digital waiver successfully filed and verified.',
      waiver: data,
    };
  }
}