import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices'; // <-- 1. Import RpcException!
import { SupabaseFactory } from '@app/common'; 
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

    if (error) throw new RpcException(error.message); // <-- 2. Changed to RpcException
    return { success: true, qr_string: uniqueQrString, pet: data };
  }

  // 2. QR Scan Lookup Endpoint
  async lookupPetByQr(accessToken: string, qrString: string) {
    const client = SupabaseFactory.createUserClient(accessToken);
    
    const { data, error } = await client
      .schema('core')
      .from('pets')
      .select('*')
      .eq('qr_code_id', qrString)
      .eq('is_active', true)
      .single();

    if (error || !data) throw new RpcException('Invalid QR Code or inactive pet'); // <-- Changed
    return { success: true, data };
  }

  // 3. Master Check-in Workflow
  async masterCheckInWorkflow(accessToken: string, qrString: string, serviceRequestId: string) {
    const client = SupabaseFactory.createUserClient(accessToken);

    // Step A: Retrieve Profile
    const petData = await this.lookupPetByQr(accessToken, qrString);
    const pet = petData.data;

    // Step B: Check Kennel Availability & Assign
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

    // THIS is likely where the DB is failing. Now Postman will tell us exactly why!
    if (kennelError || !kennel) {
      throw new RpcException(kennelError?.message || `No available kennels for a ${pet.species}`);
    }

    // Step C: Block Duplicate Assignment 
    const { error: assignError } = await client
      .schema('core')
      .from('kennels')
      .update({ status: 'occupied', current_pet_id: pet.pet_id })
      .eq('kennel_id', kennel.kennel_id);

    if (assignError) throw new RpcException(assignError.message || 'Failed to assign kennel');

    // Step D: Log the Check-in Timestamp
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
      data: {
        pet_profile: pet,
        assigned_kennel: kennel,
        service_request: requestUpdate
      }
    };
  }
}