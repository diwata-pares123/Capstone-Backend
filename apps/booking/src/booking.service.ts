import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseFactory } from '@app/common'; // <-- Fixed the import path!

@Injectable()
export class BookingService {
  
  async fileDigitalWaiver(accessToken: string, petId: string, ownerId: string, waiverContent: string, signatureData: string) {
    const client = SupabaseFactory.createUserClient(accessToken);

    // Matches Candice's schema for booking.waivers
    const { data, error } = await client
      .schema('booking')
      .from('waivers')
      .insert({
        pet_id: petId,
        owner_id: ownerId,
        waiver_content: waiverContent,
        signature_data: signatureData, // Base64 image string from Maxene's frontend
        signed_at: new Date().toISOString()
      })
      .select()
      .single();

    if (error) throw new HttpException(error.message, HttpStatus.BAD_REQUEST);
    
    return { success: true, message: 'Waiver filed successfully', data };
  }
}