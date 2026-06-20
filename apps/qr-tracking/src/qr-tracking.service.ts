import { Injectable, Logger } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common'; 
import * as crypto from 'node:crypto';

@Injectable()
export class QrTrackingService {
  private readonly logger = new Logger(QrTrackingService.name);

  // =====================================
  // GAP FIX: Create Pet Profile
  // =====================================
  async createPetProfile(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    
    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError || !authData?.user) {
      throw new RpcException('Invalid or expired authentication session.');
    }

    const finalOwnerId = authData.user.id || payload.ownerId || payload.owner_id;
    const weightValue = payload.weight || payload.weight_kg;

    const { token, ownerId, owner_id, weight, weight_kg, ...petData } = payload;
    
    const { data, error } = await client
      .schema('core')
      .from('pets')
      .insert({ 
        owner_id: finalOwnerId, 
        weight_kg: weightValue,
        ...petData 
      })
      .select()
      .single();

    if (error) {
      this.logger.error(`[createPetProfile] Database Insert Failed: ${error.message}`);
      throw new RpcException(error.message);
    }
    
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
  // SPRINT 5: REAL-TIME TRACKING API
  // =====================================

  private async validateKennelPetChain(client: any, kennel_id: string, pet_id: string): Promise<boolean> {
    this.logger.debug(`[Integrity Check] Validating Kennel: ${kennel_id} against Pet: ${pet_id}`);

    const { data: kennelData, error: kennelError } = await client
      .schema('core') 
      .from('kennels')
      .select('current_pet_id')
      .eq('kennel_id', kennel_id)
      .single();

    if (kennelError) {
      this.logger.error(`[Integrity Check] DB Query Failed: ${kennelError.message}`);
      return false; 
    }

    this.logger.debug(`[Integrity Check] DB returned current_pet_id: ${kennelData?.current_pet_id}`);
    return kennelData?.current_pet_id === pet_id;
  }

  // Matches POST /api/tracking/scan-kennel contract perfectly
  async scanKennel(payload: { token: string; kennel_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    
    const { data: kennel, error: kennelError } = await client
      .schema('core')
      .from('kennels')
      .select('current_pet_id')
      .eq('kennel_id', payload.kennel_id)
      .single();

    if (kennelError || !kennel?.current_pet_id) {
        return { success: false, message: 'Invalid scan: Kennel is empty or unregistered.' };
    }

    const { data: pet, error: petError } = await client
      .schema('core')
      .from('pets')
      .select('pet_id, name, owner_id')
      .eq('pet_id', kennel.current_pet_id)
      .single();

    if (petError || !pet) {
       return { success: false, message: 'Invalid scan: Pet data not found.' };
    }

    let ownerName = 'Unknown Owner';
    if (pet.owner_id) {
      const { data: owner } = await client
        .schema('core')
        .from('users')
        .select('user_id, name')
        .eq('user_id', pet.owner_id)
        .single();
      if (owner) ownerName = owner.name;
    }

    const { data: requests, error: reqError } = await client
      .schema('qr_tracking') 
      .from('service_requests')
      .select('request_id, status')
      .eq('pet_id', pet.pet_id);

    if (reqError) {
      throw new RpcException(`Database Error on service_requests query: ${reqError.message}`);
    }

    const request = requests?.[requests.length - 1];

    if (!request) {
      throw new RpcException(`No service request found for Pet ID: ${pet.pet_id}.`);
    }

    return {
      success: true,
      service_request_id: request.request_id,
      pet: {
        pet_id: pet.pet_id,
        name: pet.name,
        owner_id: pet.owner_id,
        owner_name: ownerName
      },
      current_status: request.status
    };
  }

  // Matches POST /api/tracking/activity contract perfectly
  async logActivity(payload: { token: string; service_request_id: string; pet_id: string; kennel_id: string; activity_type: string; notes?: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const isChainValid = await this.validateKennelPetChain(client, payload.kennel_id, payload.pet_id);
    
    if (!isChainValid) {
      throw new RpcException({
        statusCode: 409,
        message: 'Data Integrity Failure: Scanned kennel does not match the active pet. Realtime push blocked.'
      });
    }

    const { data: authData } = await client.auth.getUser();
    
    const { data, error } = await client
      .schema('qr_tracking')
      .from('activity_logs')
      .insert({
        service_request_id: payload.service_request_id,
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
      timestamp: data.created_at || data.inserted_at || data.timestamp || new Date().toISOString(),
      message: 'Activity securely logged. Supabase Realtime broadcast triggered.'
    };
  }

  // Matches PATCH /api/tracking/status contract perfectly
  async updateStatus(payload: { token: string; service_request_id: string; new_status: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: prev } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('status')
      .eq('request_id', payload.service_request_id)
      .single();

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

  // Matches GET /api/tracking/feed/:pet_id contract perfectly
  async getActivityFeed(payload: { token: string; pet_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: requests } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('status')
      .eq('pet_id', payload.pet_id);

    const request = requests?.[requests.length - 1];

    // FIX: Safely retrieve rows without `.order('created_at')` to bypass the missing column error
    const { data: logs, error } = await client
      .schema('qr_tracking')
      .from('activity_logs')
      .select('*') 
      .eq('pet_id', payload.pet_id);

    if (error) throw new RpcException(error.message);

    // FIX: Sort elements explicitly inside the JS/TS runtime environment using fallback keys
    const sortedLogs = (logs || []).sort((a: any, b: any) => {
      const timeA = new Date(a.created_at || a.inserted_at || a.timestamp || 0).getTime();
      const timeB = new Date(b.created_at || b.inserted_at || b.timestamp || 0).getTime();
      return timeB - timeA;
    });

    const loggerIds = [...new Set(sortedLogs.map((l: any) => l.logged_by).filter(Boolean))];
    let userMap = new Map();
    
    if (loggerIds.length > 0) {
      const { data: users } = await client
        .schema('core')
        .from('users')
        .select('user_id, name')
        .in('user_id', loggerIds);
        
      userMap = new Map((users || []).map((u: any) => [u.user_id, u.name]));
    }

    const formattedFeed = sortedLogs.map((log: any) => ({
      log_id: log.log_id,
      activity_type: log.activity_type,
      timestamp: log.created_at || log.inserted_at || log.timestamp || new Date().toISOString(),
      logged_by_name: userMap.get(log.logged_by) || 'Staff Member'
    }));

    return {
      success: true,
      pet_id: payload.pet_id,
      current_status: request?.status || 'Unknown',
      activity_feed: formattedFeed
    };
  }
}