import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common'; 
import * as crypto from 'node:crypto';

@Injectable()
export class QrTrackingService {

  // =====================================
  // GAP FIX: Create Pet Profile
  // =====================================
  async createPetProfile(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { token, ownerId, weight, ...petData } = payload;
    
    const { data, error } = await client
      .schema('core')
      .from('pets')
      .insert({ 
        owner_id: ownerId, 
        weight_kg: weight,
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

  // =====================================
  // SPRINT 5: REAL-TIME TRACKING API (NO FK VERSION)
  // =====================================

  // 🛡️ Data Integrity Validation Middleware 
  private async validateKennelPetChain(client: any, kennelId: string, petId: string): Promise<boolean> {
    const { data, error } = await client
      .schema('core')
      .from('kennels')
      .select('current_pet_id')
      .eq('kennel_id', kennelId)
      .single();

    if (error || !data?.current_pet_id) return false;
    return data.current_pet_id === petId; 
  }

  async scanKennel(payload: { token: string; kennel_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    
    // 1. Get Kennel (No FK join)
    const { data: kennel, error: kennelError } = await client
      .schema('core')
      .from('kennels')
      .select('current_pet_id')
      .eq('kennel_id', payload.kennel_id)
      .single();

    if (kennelError || !kennel?.current_pet_id) {
        return { success: false, message: 'Invalid scan: Kennel is empty or unregistered.' };
    }

    // 2. Get Pet (No FK join)
    const { data: pet, error: petError } = await client
      .schema('core')
      .from('pets')
      .select('pet_id, name, owner_id')
      .eq('pet_id', kennel.current_pet_id)
      .single();

    if (petError || !pet) {
       return { success: false, message: 'Invalid scan: Pet data not found.' };
    }

    // 3. Get Owner (No FK join)
    const { data: owner } = await client
      .schema('core')
      .from('users')
      .select('user_id, name')
      .eq('user_id', pet.owner_id)
      .single();

    // 4. Resolve Active Service Request & Status
    const { data: request, error: reqError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('request_id, status')
      .eq('pet_id', pet.pet_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();

    if (reqError || !request) {
      throw new RpcException('No active ITIL service request found for this pet.');
    }

    return {
      success: true,
      service_request_id: request.request_id,
      pet: {
        pet_id: pet.pet_id,
        name: pet.name,
        owner_id: owner?.user_id || pet.owner_id,
        owner_name: owner?.name || 'Unknown Owner'
      },
      current_status: request.status
    };
  }

  async logActivity(payload: { token: string; service_request_id: string; pet_id: string; kennel_id: string; activity_type: string; notes?: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    // 🛡️ Trigger Integrity Middleware before proceeding
    const isChainValid = await this.validateKennelPetChain(client, payload.kennel_id, payload.pet_id);
    if (!isChainValid) {
      // Blocks the push and throws a strict error (No Wrong Owner Incidents)
      throw new RpcException({ 
        statusCode: 409, 
        message: 'Data Integrity Failure: Scanned kennel does not match the active pet. Realtime push blocked.' 
      });
    }

    // Identify who is logging this
    const { data: authData } = await client.auth.getUser();
    
    // Insert into Activity Logs (Triggers Supabase Realtime)
    const { data, error } = await client
      .schema('qr_tracking')
      .from('activity_logs')
      .insert({
        pet_id: payload.pet_id,
        kennel_id: payload.kennel_id,
        activity_type: payload.activity_type,
        notes: payload.notes || '',
        logged_by: authData.user?.id
      })
      .select()
      .single();

    if (error) throw new RpcException(error.message);

    return {
      success: true,
      log_id: data.log_id,
      activity_type: data.activity_type,
      timestamp: new Date().toISOString(),
      message: 'Activity securely logged. Supabase Realtime broadcast triggered.'
    };
  }

  async updateStatus(payload: { token: string; service_request_id: string; new_status: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    // Fetch previous status
    const { data: prev } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('status')
      .eq('request_id', payload.service_request_id)
      .single();

    // Update to new status
    const { data, error } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .update({ status: payload.new_status })
      .eq('request_id', payload.service_request_id)
      .select()
      .single();

    if (error) throw new RpcException(error.message);

    return {
      success: true,
      previous_status: prev?.status || 'Unknown',
      new_status: data.status,
      message: 'ITIL Service Request status updated.'
    };
  }

  async getActivityFeed(payload: { token: string; pet_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    // 1. Get current ITIL status
    const { data: request } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('status')
      .eq('pet_id', payload.pet_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();

    // 2. Fetch raw historical feed (No FK Join)
    const { data: logs, error } = await client
      .schema('qr_tracking')
      .from('activity_logs')
      .select('log_id, activity_type, created_at, notes, logged_by')
      .eq('pet_id', payload.pet_id)
      .order('created_at', { ascending: false });

    if (error) throw new RpcException(error.message);

    // 3. Extract user IDs and fetch logger names
    const loggerIds = [...new Set(logs.map((l: any) => l.logged_by))];
    let userMap = new Map();
    
    if (loggerIds.length > 0) {
      const { data: users } = await client
        .schema('core')
        .from('users')
        .select('user_id, name')
        .in('user_id', loggerIds);
        
      userMap = new Map((users || []).map((u: any) => [u.user_id, u.name]));
    }

    const formattedFeed = logs.map((log: any) => ({
      log_id: log.log_id,
      activity_type: log.activity_type,
      timestamp: log.created_at,
      logged_by_name: userMap.get(log.logged_by) || 'Staff'
    }));

    return {
      success: true,
      pet_id: payload.pet_id,
      current_status: request?.status || 'Unknown',
      activity_feed: formattedFeed
    };
  }
}