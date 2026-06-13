import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseFactory } from '@app/common'; // <-- Fixed the import path!
import * as crypto from 'crypto';

@Injectable()
export class QrTrackingService {

  // 1. QR Code Generation API
  async generatePetQrCode(accessToken: string, petId: string) {
    const client = SupabaseFactory.createUserClient(accessToken);
    const uniqueQrString = crypto.randomUUID(); 
    
    const { data, error } = await client
      .schema('core')
      .from('pets')
      .update({ qr_code_id: uniqueQrString })
      .eq('pet_id', petId)
      .select()
      .single();

    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true, qr_string: uniqueQrString, pet: data };
  }

  // 2. QR Scan Lookup Endpoint
  async lookupPetByQr(accessToken: string, qrString: string) {
    const client = SupabaseFactory.createUserClient(accessToken);
    
    // Candice's Query #1
    const { data, error } = await client
      .schema('core')
      .from('pets')
      .select('*')
      .eq('qr_code_id', qrString)
      .eq('is_active', true)
      .single();

    if (error || !data) throw new HttpException('Invalid QR Code or inactive pet', HttpStatus.NOT_FOUND);
    return { success: true, data };
  }

  // 3. Master Check-in Workflow (Lookup -> Assign Kennel -> Log Check-in)
  async masterCheckInWorkflow(accessToken: string, qrString: string, serviceRequestId: string) {
    const client = SupabaseFactory.createUserClient(accessToken);

    // Step A: Retrieve Profile by QR Code (Reusing lookup logic)
    const petData = await this.lookupPetByQr(accessToken, qrString);
    const pet = petData.data;

    // Step B: Check Kennel Availability & Assign (Candice's Query #2)
    const { data: kennel, error: kennelError } = await client
      .schema('core')
      .from('kennels')
      .select('kennel_id, kennel_number, room')
      .eq('animal_type', pet.species.toLowerCase()) // 'dog' or 'cat'
      .eq('status', 'available')
      .is('current_pet_id', null)
      .order('kennel_number', { ascending: true })
      .limit(1)
      .single();

    if (kennelError || !kennel) {
      throw new HttpException(`No available kennels for a ${pet.species}`, HttpStatus.CONFLICT);
    }

    // Step C: Block Duplicate Assignment (Update Kennel)
    const { error: assignError } = await client
      .schema('core')
      .from('kennels')
      .update({ status: 'occupied', current_pet_id: pet.pet_id })
      .eq('kennel_id', kennel.kennel_id);

    if (assignError) throw new HttpException('Failed to assign kennel', HttpStatus.INTERNAL_SERVER_ERROR);

    // Step D: Log the Check-in Timestamp (Candice's Query #3)
    const { data: requestUpdate, error: requestError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .update({
        check_in_timestamp: new Date().toISOString(),
        status: 'checked_in',
        kennel_id: kennel.kennel_id
      })
      .eq('request_id', serviceRequestId)
      .select()
      .single();

    if (requestError) throw new HttpException(requestError.message, HttpStatus.INTERNAL_SERVER_ERROR);

    return {
      success: true,
      message: 'Check-in complete under 2 minutes.',
      data: {
        pet_profile: pet,
        assigned_kennel: kennel,
        service_request: requestUpdate
      }
    };
  }
}