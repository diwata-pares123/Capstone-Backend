import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common'; 
import * as crypto from 'crypto';

@Injectable()
export class QrTrackingService {

  // =====================================
  // GAP FIX: Create Pet Profile
  // =====================================
  // =====================================
  // GAP FIX: Create Pet Profile
  // =====================================
  async createPetProfile(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    // Destructure 'weight' out of the payload to handle the schema mismatch
    const { token, ownerId, weight, ...petData } = payload;
    
    const { data, error } = await client
      .schema('core')
      .from('pets')
      .insert({ 
        owner_id: ownerId, 
        weight_kg: weight, // <-- Explicitly map the incoming 'weight' to 'weight_kg'
        ...petData 
      })
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    return { success: true, pet_id: data.pet_id, message: 'Pet profile created successfully.' };
  }

  // =====================================
  // SPRINT 2: EXISTING WORKFLOWS
  // =====================================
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

    if (error) throw new RpcException(error.message); 
    return { success: true, qr_string: uniqueQrString, pet: data };
  }

  async lookupPetByQr(accessToken: string, qrString: string) {
    const client = SupabaseFactory.createUserClient(accessToken);
    
    const { data, error } = await client
      .schema('core')
      .from('pets')
      .select('*')
      .eq('qr_code_id', qrString)
      .eq('is_active', true)
      .single();

    if (error || !data) throw new RpcException('Invalid QR Code or inactive pet'); 
    return { success: true, data };
  }

  async masterCheckInWorkflow(accessToken: string, qrString: string, serviceRequestId: string) {
    const client = SupabaseFactory.createUserClient(accessToken);

    const petData = await this.lookupPetByQr(accessToken, qrString);
    const pet = petData.data;

    const { data: kennel, error: kennelError } = await client
      .schema('core')
      .from('kennels')
      .select('kennel_id, kennel_number, room')
      .eq('animal_type', pet.species.toLowerCase())
      .eq('status', 'available')
      .is('current_pet_id', null)
      .order('kennel_number', { ascending: true })
      .limit(1)
      .single();

    if (kennelError || !kennel) {
      throw new RpcException(kennelError?.message || `No available kennels for a ${pet.species}`);
    }

    const { error: assignError } = await client
      .schema('core')
      .from('kennels')
      .update({ status: 'occupied', current_pet_id: pet.pet_id })
      .eq('kennel_id', kennel.kennel_id);

    if (assignError) throw new RpcException(assignError.message || 'Failed to assign kennel');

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

    if (requestError) throw new RpcException(requestError.message);

    return {
      success: true,
      message: 'Check-in complete under 2 minutes.',
      data: { pet_profile: pet, assigned_kennel: kennel, service_request: requestUpdate }
    };
  }
}