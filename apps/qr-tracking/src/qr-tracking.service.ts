import { Injectable, Logger } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import {
  SupabaseFactory,
  EncryptionUtil,
  buildPaginatedResponse,
  parsePagination,
  rangeOrEmpty,
  verifySupabaseUserRpc,
  createSignedUrlMap,
  mapPhotoAiStatus,
  shouldNotifyFlagged,
} from '@app/common'; // 👈 Added EncryptionUtil
import * as crypto from 'node:crypto';

@Injectable()
export class QrTrackingService {
  private readonly logger = new Logger(QrTrackingService.name);

  // =====================================
  // GAP FIX: Create Pet Profile (ENCRYPTED)
  // =====================================
  async createPetProfile(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const authUser = await verifySupabaseUserRpc(client);

    // GAP FIX: previously `authUser.id || payload.ownerId || payload.owner_id`
    // — authUser.id is always truthy for an authenticated caller, so the
    // other two were dead code and every pet silently became owned by
    // whichever staff member created it. Same on_behalf_of pattern as
    // submitFeedback: verified against a real Pet Owner account, not
    // trusted blindly. Pet Owner (role 4) may not use it at all — would
    // otherwise let any pet owner register a pet under someone else's
    // account just by supplying their id.
    let finalOwnerId = authUser.id;
    if (payload.on_behalf_of_owner_id) {
      if (payload.roleId === 4) {
        throw new RpcException({
          statusCode: 403,
          message:
            'Pet Owner cannot register a pet on behalf of another customer.',
        });
      }
      const adminClient = SupabaseFactory.createAdminClient();
      const { data: targetOwner, error: ownerLookupError } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, role_id')
        .eq('user_id', payload.on_behalf_of_owner_id)
        .maybeSingle();
      if (ownerLookupError) throw new RpcException(ownerLookupError.message);
      if (targetOwner?.role_id !== 4) {
        throw new RpcException({
          statusCode: 400,
          message: 'on_behalf_of_owner_id must be a real Pet Owner account.',
        });
      }
      finalOwnerId = targetOwner.user_id;
    }
    const weightValue = payload.weight || payload.weight_kg;

    const {
      token,
      callerId,
      roleId,
      on_behalf_of_owner_id,
      weight,
      weight_kg,
      ...petData
    } = payload;

    if (!petData.species) {
      throw new RpcException({
        statusCode: 400,
        message:
          'species is required (e.g., "Dog" or "Cat") — it is used later to match the pet to an available kennel during check-in.',
      });
    }

    const weightNum = Number(weightValue);
    if (
      weightValue === undefined ||
      weightValue === null ||
      weightValue === '' ||
      Number.isNaN(weightNum)
    ) {
      throw new RpcException({
        statusCode: 400,
        message:
          'weight must be a plain number in kilograms (e.g., 8.5) — do not include units like "lbs" or "kg" in the value.',
      });
    }

    // 🔒 AES-256 ENCRYPTION INTERCEPTOR 🔒
    if (petData.vaccination_status)
      petData.vaccination_status = EncryptionUtil.encrypt(
        petData.vaccination_status,
      );
    if (petData.allergies)
      petData.allergies = EncryptionUtil.encrypt(petData.allergies);
    if (petData.medications)
      petData.medications = EncryptionUtil.encrypt(petData.medications);
    if (petData.dietary_restrictions)
      petData.dietary_restrictions = EncryptionUtil.encrypt(
        petData.dietary_restrictions,
      );
    if (petData.triggers)
      petData.triggers = EncryptionUtil.encrypt(petData.triggers);

    // GAP FIX: QR generation used to be a separate follow-up call the FE
    // made right after creation (MyPetPage.jsx's generateQrCode), wrapped
    // in a try/catch that silently fell back to a fake local QR on any
    // failure (network blip, timeout) — "best-effort, never block saving
    // the pet over this." That's exactly how real pets ended up with
    // qr_code_id staying null forever (confirmed: 22 real-account pets,
    // the actual cause of Front Desk's check-in silently fake-succeeding
    // for them). Generating it in the same insert as pet creation removes
    // the separate network round-trip entirely, so there's nothing left to
    // silently fail — every new pet gets a real qr_code_id atomically.
    // Same uniqueQrString/qrCodeUrl logic as generatePetQrCode below.
    const qrCodeId = crypto.randomUUID();
    const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrCodeId)}`;

    const { data, error } = await client
      .schema('core')
      .from('pets')
      .insert({
        owner_id: finalOwnerId,
        weight_kg: weightNum,
        qr_code_id: qrCodeId,
        qr_code_url: qrCodeUrl,
        ...petData,
      })
      .select()
      .single();

    if (error) {
      this.logger.error(
        `[createPetProfile] Database Insert Failed: ${error.message}`,
      );
      throw new RpcException(error.message);
    }

    return {
      success: true,
      pet_id: data.pet_id,
      message: 'Pet profile created successfully.',
    };
  }

  // =====================================
  // GAP FIX: List My Pets (real UUIDs for the logged-in Pet Owner)
  // =====================================
  // GAP FIX: paginated, page 1/20 by default.
  async getMyPets(payload: {
    token: string;
    ownerId: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
    );

    const authUser = await verifySupabaseUserRpc(client);

    const { data, error, count } = await rangeOrEmpty(
      client
        .schema('core')
        .from('pets')
        .select('*', { count: 'exact' })
        .eq('owner_id', authUser.id || payload.ownerId)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .order('pet_id', { ascending: true }) // unique tiebreaker: same-timestamp pets tie across pages
        .range(from, to),
    );

    if (error) {
      this.logger.error(`[getMyPets] Database Select Failed: ${error.message}`);
      throw new RpcException(error.message);
    }

    // 🔓 AES-256 DECRYPTION INTERCEPTOR 🔓
    const decrypted = (data || []).map((pet) => {
      if (pet.vaccination_status)
        pet.vaccination_status = EncryptionUtil.decrypt(pet.vaccination_status);
      if (pet.allergies) pet.allergies = EncryptionUtil.decrypt(pet.allergies);
      if (pet.medications)
        pet.medications = EncryptionUtil.decrypt(pet.medications);
      if (pet.dietary_restrictions)
        pet.dietary_restrictions = EncryptionUtil.decrypt(
          pet.dietary_restrictions,
        );
      if (pet.triggers) pet.triggers = EncryptionUtil.decrypt(pet.triggers);
      return pet;
    });

    return {
      success: true,
      ...buildPaginatedResponse(decrypted, page, pageSize, count || 0),
    };
  }

  // GAP FIX: the FE's "Delete Pet" button was local-only — no backend
  // call existed at all (checked: only POST/GET exist for core/pets).
  // Soft-delete via the existing is_active column (already there, already
  // used as the real filter on getMyPets above and lookup_qr elsewhere)
  // rather than a hard DELETE — a pet likely has real booking/tracking
  // history that shouldn't be orphaned, same reasoning already used for
  // staff accounts (setAccountActive, auth.service.ts). Admin client +
  // an explicit ownership check in code, not just RLS: there's no
  // existing precedent of Pet Owner holding UPDATE rights on core.pets,
  // and this exact "RLS silently matches 0 rows, no error" class of bug
  // has hit this codebase multiple times already this session.
  async deactivatePet(payload: { token: string; petId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);

    const adminClient = SupabaseFactory.createAdminClient();
    const { data: pet, error: fetchError } = await adminClient
      .schema('core')
      .from('pets')
      .select('pet_id, owner_id, is_active')
      .eq('pet_id', payload.petId)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!pet)
      throw new RpcException({ statusCode: 404, message: 'Pet not found.' });
    if (pet.owner_id !== authUser.id)
      throw new RpcException({
        statusCode: 403,
        message: 'You can only delete your own pet.',
      });

    if (!pet.is_active) {
      return { success: true, message: 'Pet profile already deleted.' };
    }

    const { error: updateError } = await adminClient
      .schema('core')
      .from('pets')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('pet_id', payload.petId);
    if (updateError) throw new RpcException(updateError.message);

    return { success: true, message: 'Pet profile deleted.' };
  }

  // GAP FIX: no update endpoint existed at all — the FE's "Edit Pet" flow
  // was calling create_pet unconditionally, minting a duplicate pet row on
  // every edit instead of updating the original. Same ownership-check +
  // admin-client pattern as deactivatePet above (Pet Owner has no UPDATE
  // rights on core.pets via RLS either). Partial update: only fields
  // actually present on the payload are changed.
  async updatePetProfile(
    payload: { token: string; petId: string } & Record<string, any>,
  ) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);

    const adminClient = SupabaseFactory.createAdminClient();
    const { data: pet, error: fetchError } = await adminClient
      .schema('core')
      .from('pets')
      .select('pet_id, owner_id, is_active')
      .eq('pet_id', payload.petId)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!pet)
      throw new RpcException({ statusCode: 404, message: 'Pet not found.' });
    if (pet.owner_id !== authUser.id)
      throw new RpcException({
        statusCode: 403,
        message: 'You can only update your own pet.',
      });
    if (!pet.is_active)
      throw new RpcException({
        statusCode: 409,
        message: 'Cannot update a deactivated pet profile.',
      });

    const { token, petId, weight, ...rest } = payload;
    const updateData: Record<string, any> = { ...rest };
    if (weight !== undefined) updateData.weight_kg = Number(weight);

    const encryptedFields = [
      'vaccination_status',
      'allergies',
      'medications',
      'dietary_restrictions',
      'triggers',
    ];
    for (const field of encryptedFields) {
      if (updateData[field])
        updateData[field] = EncryptionUtil.encrypt(updateData[field]);
    }

    if (Object.keys(updateData).length === 0) {
      throw new RpcException({
        statusCode: 400,
        message: 'No fields to update were provided.',
      });
    }
    updateData.updated_at = new Date().toISOString();

    const { data, error } = await adminClient
      .schema('core')
      .from('pets')
      .update(updateData)
      .eq('pet_id', payload.petId)
      .select()
      .single();
    if (error) throw new RpcException(error.message);

    return {
      success: true,
      data,
      message: 'Pet profile updated successfully.',
    };
  }

  // =====================================
  // SPRINT 2: EXISTING WORKFLOWS (DECRYPTED)
  // =====================================
  async generatePetQrCode(accessToken: string, petId: string) {
    const client = SupabaseFactory.createUserClient(accessToken);
    const uniqueQrString = crypto.randomUUID();
    // GAP FIX: qr_code_id (the real tracking identifier, used by
    // lookup_qr/check-in) was always set, but qr_code_url — a real,
    // renderable QR image — never was. The FE's Pet Profiles modal
    // expects an actual image to display, not a raw UUID. Same
    // QR-image-generation service MyPetPage.jsx's own local fallback
    // already uses (api.qrserver.com), just fed the real tracking ID
    // instead of a fake local one.
    const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(uniqueQrString)}`;

    // GAP FIX: .single() surfaced as a raw 500 ("Cannot coerce the result
    // to a single JSON object") whenever RLS correctly blocked the write
    // (e.g. a Pet Owner targeting someone else's pet) — the update
    // silently matched 0 rows, which is RLS working as intended, not a
    // server error. .maybeSingle() + an explicit check turns that into
    // the honest 403 it always was.
    const { data, error } = await client
      .schema('core')
      .from('pets')
      .update({ qr_code_id: uniqueQrString, qr_code_url: qrCodeUrl })
      .eq('pet_id', petId)
      .select()
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 403,
        message:
          'Pet not found, or you do not have permission to generate a QR code for it.',
      });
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

    if (error || !data)
      throw new RpcException({
        statusCode: 404,
        message: 'Invalid QR Code or inactive pet',
      });

    //  AES-256 DECRYPTION INTERCEPTOR
    if (data.vaccination_status)
      data.vaccination_status = EncryptionUtil.decrypt(data.vaccination_status);
    if (data.allergies) data.allergies = EncryptionUtil.decrypt(data.allergies);
    if (data.medications)
      data.medications = EncryptionUtil.decrypt(data.medications);
    if (data.dietary_restrictions)
      data.dietary_restrictions = EncryptionUtil.decrypt(
        data.dietary_restrictions,
      );
    if (data.triggers) data.triggers = EncryptionUtil.decrypt(data.triggers);

    return { success: true, data };
  }

  // GAP FIX: smart kennel assignment. Lives here, not behind an external AI
  // call — it's a synchronous default on check-in itself, so it works
  // identically whether triggered from the traditional UI or eventually
  // from the chatbot (both call this same check-in flow), and never
  // depends on a separate service being up. Keyword-based, not invented
  // data: reads the real free-text triggers/temperament/social_preference
  // fields already on core.pets. When the checking-in pet has no
  // sensitivity-indicating triggers (true for most pets today, since this
  // data is usually empty), behavior is byte-identical to the old
  // lowest-kennel-number logic — zero regression risk for the common case.
  private static readonly SENSITIVE_TRIGGER_KEYWORDS = [
    'loud',
    'noise',
    'barking',
    'other dogs',
    'other animals',
    'strangers',
    'children',
  ];
  private static readonly HIGH_STIMULATION_KEYWORDS = [
    'energetic',
    'vocal',
    'aggressive',
    'reactive',
    'boisterous',
    'dominant',
    'loud',
  ];

  // Same values as booking.service.ts's own copy — no shared constants
  // file exists across apps yet, so this is kept in sync manually.
  private static readonly SERVICE_TYPE_NAMES: { [id: number]: string } = {
    1: 'grooming',
    2: 'boarding',
    3: 'daycare',
    4: 'training',
    5: 'vet_consultations',
    6: 'essentials',
  };

  private hasAnyKeyword(
    text: string | null | undefined,
    keywords: string[],
  ): boolean {
    if (!text) return false;
    const lower = text.toLowerCase();
    return keywords.some((k) => lower.includes(k));
  }

  // GAP FIX: this used to only consider the INCOMING pet's own sensitivity
  // (triggers) to decide whether room-ranking even runs, while already
  // checking existing OCCUPANTS' temperament/social_preference to count
  // room conflicts — the incoming pet's own temperament/social_preference
  // were never read at all, confirmed live by an external review. Reusing
  // the exact same HIGH_STIMULATION_KEYWORDS list already proven on the
  // occupant side, symmetrically: a reactive/energetic incoming pet now
  // also gets routed to the quietest available room, not just one that's
  // sensitive to noise/other animals.
  private async selectBestKennel(
    client: any,
    species: string,
    newPetTriggers: string | null | undefined,
    newPetTemperament?: string | null,
    newPetSocialPreference?: string | null,
  ) {
    const { data: candidates, error } = await client
      .schema('core')
      .from('kennels')
      .select('kennel_id, kennel_number, room')
      .eq('animal_type', species.toLowerCase())
      .eq('status', 'available')
      .is('current_pet_id', null)
      .order('kennel_number', { ascending: true })
      .order('kennel_id', { ascending: true }); // deterministic pick when kennel_number ties across rooms

    if (error) throw new RpcException(error.message);
    if (!candidates || candidates.length === 0) return null;

    const isSensitive =
      this.hasAnyKeyword(
        newPetTriggers,
        QrTrackingService.SENSITIVE_TRIGGER_KEYWORDS,
      ) ||
      this.hasAnyKeyword(
        newPetTemperament,
        QrTrackingService.HIGH_STIMULATION_KEYWORDS,
      ) ||
      this.hasAnyKeyword(
        newPetSocialPreference,
        QrTrackingService.HIGH_STIMULATION_KEYWORDS,
      );
    if (!isSensitive) return candidates[0];

    const rooms = [...new Set(candidates.map((k: any) => k.room))];
    const { data: occupied, error: occError } = await client
      .schema('core')
      .from('kennels')
      .select('room, current_pet_id')
      .in('room', rooms)
      .eq('status', 'occupied')
      .not('current_pet_id', 'is', null);
    if (occError) throw new RpcException(occError.message);

    const occupantPetIds = [
      ...new Set((occupied || []).map((k: any) => k.current_pet_id)),
    ];
    let petsMap = new Map<string, any>();
    if (occupantPetIds.length > 0) {
      const { data: occupantPets, error: petsError } = await client
        .schema('core')
        .from('pets')
        .select('pet_id, temperament, social_preference')
        .in('pet_id', occupantPetIds);
      if (petsError) throw new RpcException(petsError.message);
      petsMap = new Map((occupantPets || []).map((p: any) => [p.pet_id, p]));
    }

    const roomConflictCount = new Map<string, number>();
    for (const k of occupied || []) {
      const occupantPet = petsMap.get(k.current_pet_id);
      const isHighStim =
        this.hasAnyKeyword(
          occupantPet?.temperament,
          QrTrackingService.HIGH_STIMULATION_KEYWORDS,
        ) ||
        this.hasAnyKeyword(
          occupantPet?.social_preference,
          QrTrackingService.HIGH_STIMULATION_KEYWORDS,
        );
      if (isHighStim) {
        roomConflictCount.set(k.room, (roomConflictCount.get(k.room) || 0) + 1);
      }
    }

    const scored = candidates.map((k: any) => ({
      kennel: k,
      conflicts: roomConflictCount.get(k.room) || 0,
    }));
    scored.sort(
      (a: any, b: any) =>
        a.conflicts - b.conflicts ||
        a.kennel.kennel_number - b.kennel.kennel_number,
    );
    return scored[0].kennel;
  }

  async masterCheckInWorkflow(
    accessToken: string,
    qrString: string,
    serviceRequestId: string,
  ) {
    const client = SupabaseFactory.createUserClient(accessToken);

    // GAP FIX (confirmed business decision, updated): Pet Owner picks
    // online-upload or manual-at-check-in at booking time. Online +
    // rejected now falls back to manual automatically, same as never
    // uploading at all — only blocks while a waiver is still
    // pending_review (staff hasn't reviewed it yet). Gated here, at the
    // real physical hand-off moment, not at booking confirmation (which
    // often happens days ahead). No waiver row at all (every
    // pre-existing booking, or a deliberately-manual one) is unaffected.
    const waiverCheckAdminClient = SupabaseFactory.createAdminClient();
    const { data: requestForWaiverCheck, error: requestLookupError } =
      await waiverCheckAdminClient
        .schema('qr_tracking')
        .from('service_requests')
        .select('booking_id')
        .eq('request_id', serviceRequestId)
        .maybeSingle();
    if (requestLookupError) throw new RpcException(requestLookupError.message);

    if (requestForWaiverCheck?.booking_id) {
      const { data: waiver } = await waiverCheckAdminClient
        .schema('booking')
        .from('waivers')
        .select('status')
        .eq('booking_id', requestForWaiverCheck.booking_id)
        .maybeSingle();
      if (waiver?.status === 'pending_review') {
        throw new RpcException({
          statusCode: 409,
          message:
            "This booking's waiver is still pending review — check-in requires it to be verified or reviewed first.",
        });
      }
    }

    const petData = await this.lookupPetByQr(accessToken, qrString); // Automatically decrypted by lookupPetByQr
    const pet = petData.data;

    const kennel = await this.selectBestKennel(
      client,
      pet.species,
      pet.triggers,
      pet.temperament,
      pet.social_preference,
    );

    if (!kennel) {
      // GAP FIX: this was a bare-string RpcException, which defaults to a
      // generic 500 "retryable: true" — misleading for a real, accurate
      // business state (capacity full), not a server error. Confirmed via
      // the FE's reproduction: the message itself was correct, just
      // surfaced as a crash instead of a clean, non-retryable 409.
      throw new RpcException({
        statusCode: 409,
        message: `No available kennels for a ${pet.species}.`,
      });
    }

    // GAP FIX: selectBestKennel's own SELECT (status='available') isn't
    // atomic with this write -- two concurrent check-ins for the same
    // species could both pick the same kennel, and without re-checking
    // status here, the second write would silently clobber the first
    // pet's occupancy with no error (same root cause as, though not
    // identical to, this project's silent-success-on-0-rows bug class).
    // Same re-verify-at-write-time pattern reassignKennel's own occupy
    // step already uses below. Nothing has been written yet at this point
    // in check-in, so a lost race can safely surface as a clean 409 --
    // no rollback needed.
    const { data: assigned, error: assignError } = await client
      .schema('core')
      .from('kennels')
      .update({ status: 'occupied', current_pet_id: pet.pet_id })
      .eq('kennel_id', kennel.kennel_id)
      .eq('status', 'available')
      .is('current_pet_id', null)
      .select('kennel_id')
      .maybeSingle();

    if (assignError)
      throw new RpcException(assignError.message || 'Failed to assign kennel');
    if (!assigned)
      throw new RpcException({
        statusCode: 409,
        message: 'That kennel was just taken by another check-in -- please try again.',
      });

    const { data: requestUpdate, error: requestError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .update({
        check_in_timestamp: new Date().toISOString(),
        status: 'checked_in',
        kennel_id: kennel.kennel_id,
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
        service_request: requestUpdate,
      },
    };
  }

  // GAP FIX: check-in above occupies a kennel, but nothing anywhere ever
  // released one back — a real, growing resource leak in production, not
  // just a testing artifact (confirmed: kennel occupancy only ever gets
  // set, never cleared, anywhere in this codebase). Explicit, separate
  // check-out action, per business decision — deliberately independent of
  // payment/status-update, matching real boarding-facility software where
  // payment and physical pickup aren't always the same moment.
  async checkOutKennel(payload: { token: string; kennel_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: kennel, error: kennelError } = await client
      .schema('core')
      .from('kennels')
      .select('kennel_id, status, current_pet_id')
      .eq('kennel_id', payload.kennel_id)
      .single();

    if (kennelError || !kennel)
      throw new RpcException({ statusCode: 404, message: 'Kennel not found.' });
    if (kennel.status !== 'occupied' || !kennel.current_pet_id) {
      throw new RpcException({
        statusCode: 409,
        message: 'Kennel is not currently occupied — nothing to check out.',
      });
    }

    const { error: releaseError } = await client
      .schema('core')
      .from('kennels')
      .update({ status: 'available', current_pet_id: null })
      .eq('kennel_id', payload.kennel_id);

    if (releaseError) throw new RpcException(releaseError.message);

    // GAP FIX: stamps the matching service_request's check_out_timestamp,
    // previously set nowhere in the codebase. Matched by kennel_id (written
    // at check-in) + check_out_timestamp still null, not by a specific
    // status string, since status may have moved on since check-in (e.g.
    // to 'Under Care') by the time checkout happens. Best-effort: the
    // kennel is already released above, so a missing/ambiguous match here
    // never blocks the actual checkout.
    const { data: request } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('request_id')
      .eq('kennel_id', payload.kennel_id)
      .is('check_out_timestamp', null)
      .order('check_in_timestamp', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (request) {
      // GAP FIX: status never moved past 'checked_in' here — nothing else
      // in the app ever closes it out (checked the whole frontend: no
      // caller of PATCH /tracking/status exists anywhere, despite
      // Attendant/Groomer technically having role access to it), so every
      // checkout left the booking permanently showing "In Progress" after
      // a refetch. 'completed' (lowercase) specifically — it's the only
      // value every FE status map recognizes without exception; some
      // existing rows/maps use 'Closed' (capitalized) inconsistently,
      // which doesn't match everywhere (e.g. GrommerAttendantView.jsx's
      // own SERVICE_REQUEST_STATUS_LABEL only has lowercase `completed`
      // mapped correctly alongside a differently-cased 'Closed' key).
      await client
        .schema('qr_tracking')
        .from('service_requests')
        .update({
          check_out_timestamp: new Date().toISOString(),
          status: 'completed',
        })
        .eq('request_id', request.request_id);
    }

    return {
      success: true,
      kennel_id: payload.kennel_id,
      message: 'Kennel checked out and released.',
    };
  }

  // GAP FIX: check-in has always auto-assigned a kennel (selectBestKennel
  // above, already pet-preference-aware) with no way to change it -- the
  // Kennels tab's own comment flagged this as "needs the backend." Business
  // decision: keep check-in itself a single fast action (unchanged), and
  // add this as a separate, explicit move instead of folding a kennel
  // picker into check-in -- same reasoning as checkOutKennel being its own
  // action rather than a side effect of something else. Front Desk only
  // (@Roles enforced at the gateway).
  async reassignKennel(payload: {
    token: string;
    from_kennel_id: string;
    to_kennel_id: string;
  }) {
    if (payload.from_kennel_id === payload.to_kennel_id) {
      throw new RpcException({
        statusCode: 400,
        message: 'This pet is already in that kennel.',
      });
    }

    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: fromKennel, error: fromError } = await client
      .schema('core')
      .from('kennels')
      .select('kennel_id, status, current_pet_id, animal_type')
      .eq('kennel_id', payload.from_kennel_id)
      .maybeSingle();
    if (fromError) throw new RpcException(fromError.message);
    if (!fromKennel)
      throw new RpcException({ statusCode: 404, message: 'Kennel not found.' });
    if (fromKennel.status !== 'occupied' || !fromKennel.current_pet_id) {
      throw new RpcException({
        statusCode: 409,
        message: 'This kennel is not currently occupied — nothing to move.',
      });
    }

    const { data: toKennel, error: toError } = await client
      .schema('core')
      .from('kennels')
      .select('kennel_id, status, current_pet_id, animal_type')
      .eq('kennel_id', payload.to_kennel_id)
      .maybeSingle();
    if (toError) throw new RpcException(toError.message);
    if (!toKennel)
      throw new RpcException({ statusCode: 404, message: 'Kennel not found.' });
    if (toKennel.status !== 'available' || toKennel.current_pet_id) {
      throw new RpcException({
        statusCode: 409,
        message: 'That kennel is not available.',
      });
    }
    if (toKennel.animal_type !== fromKennel.animal_type) {
      throw new RpcException({
        statusCode: 409,
        message: `That kennel is for a different animal type (${toKennel.animal_type}), not ${fromKennel.animal_type}.`,
      });
    }

    const petId = fromKennel.current_pet_id;

    // Release the old kennel first, scoped to the pet we just verified is
    // actually in it -- guards against a check-out racing in between the
    // reads above and here.
    const { data: released, error: releaseError } = await client
      .schema('core')
      .from('kennels')
      .update({ status: 'available', current_pet_id: null })
      .eq('kennel_id', payload.from_kennel_id)
      .eq('current_pet_id', petId)
      .select('kennel_id')
      .maybeSingle();
    if (releaseError) throw new RpcException(releaseError.message);
    if (!released) {
      throw new RpcException({
        statusCode: 409,
        message: 'This kennel just changed — please refresh and try again.',
      });
    }

    // Occupy the new one, scoped to still-available -- guards against
    // another check-in/reassignment racing into it between the read above
    // and here. No real cross-table transaction exists in this codebase
    // (same limitation as everywhere else using the Supabase client
    // sequentially) -- if this loses the race, roll the old kennel back
    // rather than leave the pet with no kennel at all.
    const { data: occupied, error: occupyError } = await client
      .schema('core')
      .from('kennels')
      .update({ status: 'occupied', current_pet_id: petId })
      .eq('kennel_id', payload.to_kennel_id)
      .eq('status', 'available')
      .is('current_pet_id', null)
      .select('kennel_id')
      .maybeSingle();
    if (occupyError || !occupied) {
      await client
        .schema('core')
        .from('kennels')
        .update({ status: 'occupied', current_pet_id: petId })
        .eq('kennel_id', payload.from_kennel_id);
      throw new RpcException({
        statusCode: 409,
        message: occupyError?.message || 'That kennel was just taken — please pick another.',
      });
    }

    // Best-effort, matched by pet_id (not kennel_id, since that's exactly
    // what's changing) -- same non-blocking pattern as checkOutKennel's own
    // service_request update: the kennel swap above is already the real,
    // successful state change, this just keeps the record consistent with it.
    await client
      .schema('qr_tracking')
      .from('service_requests')
      .update({ kennel_id: payload.to_kennel_id })
      .eq('pet_id', petId)
      .eq('status', 'checked_in');

    return {
      success: true,
      from_kennel_id: payload.from_kennel_id,
      to_kennel_id: payload.to_kennel_id,
      message: 'Pet moved to the new kennel.',
    };
  }

  // GAP FIX: clearing N stuck kennels previously required N sequential
  // single check-out calls -- confirmed this is a real, not hypothetical,
  // problem: a shared test environment went down after accumulated test
  // check-ins exhausted all 23 real kennels with no way to clear them
  // except one at a time. Admin-only (Business Owner), best-effort per
  // kennel: one already-available or not-found id in the batch doesn't
  // abort the rest, since the whole point is clearing a pile of
  // mixed-state stuck kennels in a single call. Same release logic as
  // checkOutKennel above, just looped with per-item error capture
  // instead of throwing on the first problem.
  async checkOutKennelBulk(payload: { token: string; kennel_ids: string[] }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const results: Array<{
      kennel_id: string;
      success: boolean;
      message: string;
    }> = [];

    for (const kennelId of payload.kennel_ids) {
      const { data: kennel, error: kennelError } = await client
        .schema('core')
        .from('kennels')
        .select('kennel_id, status, current_pet_id')
        .eq('kennel_id', kennelId)
        .maybeSingle();

      if (kennelError) {
        results.push({
          kennel_id: kennelId,
          success: false,
          message: kennelError.message,
        });
        continue;
      }
      if (!kennel) {
        results.push({
          kennel_id: kennelId,
          success: false,
          message: 'Kennel not found.',
        });
        continue;
      }
      if (kennel.status !== 'occupied' || !kennel.current_pet_id) {
        results.push({
          kennel_id: kennelId,
          success: false,
          message: 'Not currently occupied -- nothing to check out.',
        });
        continue;
      }

      const { error: releaseError } = await client
        .schema('core')
        .from('kennels')
        .update({ status: 'available', current_pet_id: null })
        .eq('kennel_id', kennelId);

      if (releaseError) {
        results.push({
          kennel_id: kennelId,
          success: false,
          message: releaseError.message,
        });
        continue;
      }

      // Same best-effort service_request close-out as the single checkout
      // above -- the kennel is already released regardless of this match.
      const { data: request } = await client
        .schema('qr_tracking')
        .from('service_requests')
        .select('request_id')
        .eq('kennel_id', kennelId)
        .is('check_out_timestamp', null)
        .order('check_in_timestamp', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (request) {
        await client
          .schema('qr_tracking')
          .from('service_requests')
          .update({
            check_out_timestamp: new Date().toISOString(),
            status: 'completed',
          })
          .eq('request_id', request.request_id);
      }

      results.push({
        kennel_id: kennelId,
        success: true,
        message: 'Kennel checked out and released.',
      });
    }

    return {
      success: true,
      released_count: results.filter((r) => r.success).length,
      failed_count: results.filter((r) => !r.success).length,
      results,
    };
  }

  // GAP FIX: lists individual kennels (not just aggregate counts, which
  // booking.service.ts's checkKennelAvailability already provides) so staff
  // can find and release specific stuck-occupied kennels via checkOutKennel
  // above, instead of only via direct DB access. Optional status filter is
  // the actual use case (?status=occupied to find stuck ones); paginated
  // per this session's pagination convention.
  async getKennelList(payload: {
    token: string;
    status?: string;
    page?: string;
    pageSize?: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
    );

    let query = client
      .schema('core')
      .from('kennels')
      .select(
        'kennel_id, kennel_number, room, animal_type, status, current_pet_id',
        { count: 'exact' },
      )
      .order('kennel_number', { ascending: true })
      .order('kennel_id', { ascending: true }) // unique tiebreaker: kennel_number is not unique across rooms
      .range(from, to);

    if (payload.status) query = query.eq('status', payload.status);

    const { data, error, count } = await rangeOrEmpty(query);
    if (error) throw new RpcException(error.message);

    // GAP FIX: returned buildPaginatedResponse's bare {data, pagination}
    // directly — every other list endpoint in this codebase wraps it in
    // {success: true, ...}, this was the one outlier. Confirmed live by
    // the FE: no top-level `success` field existed on this response at
    // all, unlike its siblings.
    return {
      success: true,
      ...buildPaginatedResponse(data || [], page, pageSize, count || 0),
    };
  }

  // =====================================
  // SPRINT 5: REAL-TIME TRACKING API
  // =====================================

  private async validateKennelPetChain(
    client: any,
    kennel_id: string,
    pet_id: string,
  ): Promise<boolean> {
    this.logger.debug(
      `[Integrity Check] Validating Kennel: ${kennel_id} against Pet: ${pet_id}`,
    );

    const { data: kennelData, error: kennelError } = await client
      .schema('core')
      .from('kennels')
      .select('current_pet_id')
      .eq('kennel_id', kennel_id)
      .single();

    if (kennelError) {
      this.logger.error(
        `[Integrity Check] DB Query Failed: ${kennelError.message}`,
      );
      return false;
    }

    this.logger.debug(
      `[Integrity Check] DB returned current_pet_id: ${kennelData?.current_pet_id}`,
    );
    return kennelData?.current_pet_id === pet_id;
  }

  async scanKennel(payload: { token: string; kennel_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: kennel, error: kennelError } = await client
      .schema('core')
      .from('kennels')
      .select('current_pet_id')
      .eq('kennel_id', payload.kennel_id)
      .single();

    // GAP FIX: "doesn't exist" and "exists but no pet checked in" were one
    // message ("empty or unregistered"), which reads as an error even for a
    // perfectly normal, expected state -- most kennels are vacant most of
    // the time. Split them so the frontend can tell a real problem (QR
    // doesn't match any kennel) from routine information (this kennel just
    // isn't occupied right now) and render each differently.
    if (kennelError || !kennel) {
      return {
        success: false,
        reason: 'not_found',
        message: 'Invalid scan: this QR code is not a registered kennel.',
      };
    }
    if (!kennel.current_pet_id) {
      return {
        success: false,
        reason: 'not_occupied',
        message: 'This kennel is not occupied -- no pet or booking is tied to it right now.',
      };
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

    // GAP FIX: was querying by pet_id and taking requests.at(-1) with no
    // ORDER BY -- a pet with more than one service_request on record (any
    // repeat visitor) had no guarantee that "last in the unordered array"
    // meant "most recent," and nothing excluded old completed/cancelled
    // requests from a prior stay. service_requests already carries its own
    // kennel_id (the exact kennel this is: core.kennels.current_pet_id only
    // ever points at ONE pet, but that pet can have many historical
    // requests) -- querying by the kennel actually being scanned, ordered
    // by created_at, is the unambiguous match for "the request this kennel
    // is currently holding."
    const { data: requests, error: reqError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('request_id, booking_id, status')
      .eq('kennel_id', payload.kennel_id)
      .order('created_at', { ascending: false })
      .limit(1);

    if (reqError) {
      throw new RpcException(
        `Database Error on service_requests query: ${reqError.message}`,
      );
    }

    const request = requests[0];
    if (!request) {
      throw new RpcException({
        statusCode: 404,
        message: `No service request found for Kennel ID: ${payload.kennel_id}.`,
      });
    }

    return {
      success: true,
      kennel_id: payload.kennel_id,
      service_request_id: request.request_id,
      booking_id: request.booking_id,
      pet: {
        pet_id: pet.pet_id,
        name: pet.name,
        owner_id: pet.owner_id,
        owner_name: ownerName,
      },
      current_status: request.status,
    };
  }

  async getServiceRequest(payload: { token: string; service_request_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data, error } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('request_id, booking_id, pet_id, kennel_id, status')
      .eq('request_id', payload.service_request_id)
      .single();

    if (error || !data) {
      throw new RpcException({
        statusCode: 404,
        message: `No service request found for ID: ${payload.service_request_id}.`,
      });
    }

    return { success: true, data };
  }

  async logActivity(payload: {
    token: string;
    service_request_id: string;
    pet_id: string;
    kennel_id: string;
    activity_type: string;
    notes?: string;
  }) {
    // GAP FIX: same class of bug as billing_items -- activity_logs' own
    // "Attendant insert activity logs" RLS policy (WITH CHECK:
    // core.get_user_role() = 3) is the identical pattern already proven
    // broken for role 3 on billing_items (policy SQL verified correct by
    // direct simulation, function not shadowed, grants fine -- the break
    // is in Supabase's own plumbing for this call shape, not this
    // codebase). This endpoint is only ever reached via the gateway's
    // POST /tracking/activity, already gated by @Roles(1, 2, 3) -- same
    // admin-client fix, same reasoning.
    const adminClient = SupabaseFactory.createAdminClient();

    const isChainValid = await this.validateKennelPetChain(
      adminClient,
      payload.kennel_id,
      payload.pet_id,
    );

    if (!isChainValid) {
      throw new RpcException({
        statusCode: 409,
        message:
          'Data Integrity Failure: Scanned kennel does not match the active pet. Realtime push blocked.',
      });
    }

    const authUser = await verifySupabaseUserRpc(adminClient, payload.token);

    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('activity_logs')
      .insert({
        service_request_id: payload.service_request_id,
        pet_id: payload.pet_id,
        kennel_id: payload.kennel_id,
        activity_type: payload.activity_type,
        notes: payload.notes || '',
        logged_by: authUser.id,
      })
      .select()
      .single();

    if (error) throw new RpcException(error.message);

    return {
      success: true,
      log_id: data.log_id,
      activity_type: data.activity_type,
      timestamp:
        data.created_at ||
        data.inserted_at ||
        data.timestamp ||
        new Date().toISOString(),
      message:
        'Activity securely logged. Supabase Realtime broadcast triggered.',
    };
  }

  async updateStatus(payload: {
    token: string;
    service_request_id: string;
    new_status: string;
  }) {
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
      message: 'ITIL Service Request status updated.',
    };
  }

  // GAP FIX: the Pet Owner's "Track [pet]" page used to pair this real feed
  // with a second, fully hardcoded "activity this week" day-by-day card
  // (fictional staff names, stock photos, fixed PAW-40x service IDs) that
  // rendered regardless of what this endpoint actually returned. Reshaping
  // the response into real per-stay groups (one per service_request, i.e.
  // one per actual checked-in visit) lets the frontend build that same
  // day-by-day view from genuine data instead. Also restores `notes` --
  // the old flat `activity_feed` silently dropped it even though the
  // frontend was already reading `item.notes` on every entry.
  async getActivityFeed(payload: { token: string; pet_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: requests, error: requestsError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select(
        'request_id, booking_id, kennel_id, status, check_in_timestamp, check_out_timestamp',
      )
      .eq('pet_id', payload.pet_id)
      .not('check_in_timestamp', 'is', null)
      .order('check_in_timestamp', { ascending: false });
    if (requestsError) throw new RpcException(requestsError.message);

    const { data: logs, error: logsError } = await client
      .schema('qr_tracking')
      .from('activity_logs')
      .select('*')
      .eq('pet_id', payload.pet_id);
    if (logsError) throw new RpcException(logsError.message);

    const kennelIds = [
      ...new Set((requests || []).map((r: any) => r.kennel_id).filter(Boolean)),
    ];
    const bookingIds = [
      ...new Set((requests || []).map((r: any) => r.booking_id).filter(Boolean)),
    ];
    const loggerIds = [
      ...new Set((logs || []).map((l: any) => l.logged_by).filter(Boolean)),
    ];

    const [kennelsRes, bookingsRes, usersRes] = await Promise.all([
      kennelIds.length
        ? client
            .schema('core')
            .from('kennels')
            .select('kennel_id, kennel_number')
            .in('kennel_id', kennelIds)
        : Promise.resolve({ data: [] }),
      bookingIds.length
        ? client
            .schema('booking')
            .from('bookings')
            .select('booking_id, service_type_id')
            .in('booking_id', bookingIds)
        : Promise.resolve({ data: [] }),
      loggerIds.length
        ? client
            .schema('core')
            .from('users')
            .select('user_id, name')
            .in('user_id', loggerIds)
        : Promise.resolve({ data: [] }),
    ]);

    const kennelNumberMap = new Map(
      (kennelsRes.data || []).map((k: any) => [k.kennel_id, k.kennel_number]),
    );
    const bookingMap = new Map(
      (bookingsRes.data || []).map((b: any) => [b.booking_id, b]),
    );
    const userMap = new Map(
      (usersRes.data || []).map((u: any) => [u.user_id, u.name]),
    );

    const logsByRequest = new Map<string, any[]>();
    for (const log of logs || []) {
      const key = log.service_request_id;
      if (!logsByRequest.has(key)) logsByRequest.set(key, []);
      logsByRequest.get(key)!.push(log);
    }

    const stays = (requests || []).map((r: any) => {
      const booking = bookingMap.get(r.booking_id);
      const activities = (logsByRequest.get(r.request_id) || [])
        .slice()
        .sort(
          (a: any, b: any) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
        )
        .map((log: any) => ({
          log_id: log.log_id,
          activity_type: log.activity_type,
          notes: log.notes || '',
          timestamp: log.timestamp,
          logged_by_name: userMap.get(log.logged_by) || 'Staff Member',
        }));
      return {
        service_request_id: r.request_id,
        booking_id: r.booking_id,
        service_type: booking
          ? QrTrackingService.SERVICE_TYPE_NAMES[booking.service_type_id] ||
            String(booking.service_type_id)
          : null,
        kennel_number: kennelNumberMap.get(r.kennel_id) ?? null,
        status: r.status,
        check_in_timestamp: r.check_in_timestamp,
        check_out_timestamp: r.check_out_timestamp,
        activities,
      };
    });

    return {
      success: true,
      pet_id: payload.pet_id,
      current_status: stays[0]?.status || 'Unknown',
      stays,
    };
  }

  // =====================================
  // LIVE UPDATES
  // Replaces Capstone-Frontend's utils/trackingUpdateStore.js (local-only,
  // by its own header comment -- "the backend activity log has no media
  // field yet"). Image-only (confirmed business decision) -- real photo
  // bytes live in a private Storage bucket, same pattern as waiver scans,
  // not a base64 blob in the row. Media is ephemeral by design: purged a
  // fixed grace period after the booking's own checkout, lazily on read
  // (no scheduler anywhere else in this codebase, so this doesn't add one).
  // =====================================
  private static readonly LIVE_UPDATE_MEDIA_BUCKET = 'live-update-media';
  private static readonly LIVE_UPDATE_ALLOWED_MIME = [
    'image/jpeg',
    'image/png',
    'image/webp',
  ];
  private static readonly LIVE_UPDATE_GRACE_PERIOD_DAYS = 7;

  async createLiveUpdate(payload: {
    token: string;
    bookingId: string;
    petId?: string;
    title: string;
    caption?: string;
    mediaBase64: string;
    mime: string;
  }) {
    if (!QrTrackingService.LIVE_UPDATE_ALLOWED_MIME.includes(payload.mime)) {
      throw new RpcException({
        statusCode: 400,
        message:
          'Live updates accept photos only (image/jpeg, image/png, image/webp) -- not video.',
      });
    }

    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);

    const buffer = Buffer.from(
      payload.mediaBase64.replace(/^data:.*;base64,/, ''),
      'base64',
    );
    const ext = payload.mime.split('/')[1];
    const path = `${payload.bookingId}/${Date.now()}.${ext}`;

    const adminClient = SupabaseFactory.createAdminClient();
    const { error: uploadError } = await adminClient.storage
      .from(QrTrackingService.LIVE_UPDATE_MEDIA_BUCKET)
      .upload(path, buffer, { contentType: payload.mime });
    if (uploadError)
      throw new RpcException(
        `Live update photo upload failed: ${uploadError.message}`,
      );

    const { data, error } = await client
      .schema('qr_tracking')
      .from('live_updates')
      .insert({
        booking_id: payload.bookingId,
        pet_id: payload.petId ?? null,
        title: payload.title,
        caption: payload.caption ?? null,
        media_path: path,
        mime: payload.mime,
        sent_by: authUser.id,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);

    const { data: signed } = await adminClient.storage
      .from(QrTrackingService.LIVE_UPDATE_MEDIA_BUCKET)
      .createSignedUrl(path, 600);

    return {
      success: true,
      data: {
        ...this.formatLiveUpdate(data),
        media_url: signed?.signedUrl || null,
      },
    };
  }

  async listLiveUpdatesForPet(payload: { token: string; petId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const adminClient = SupabaseFactory.createAdminClient();

    const { data: rows, error } = await client
      .schema('qr_tracking')
      .from('live_updates')
      .select('*')
      .eq('pet_id', payload.petId)
      .order('created_at', { ascending: false });
    if (error) throw new RpcException(error.message);

    const candidates = rows || [];
    if (candidates.length === 0) return { success: true, data: [] };

    const bookingIds = [...new Set(candidates.map((r: any) => r.booking_id))];
    const { data: checkouts } = await adminClient
      .schema('qr_tracking')
      .from('service_requests')
      .select('booking_id, check_out_timestamp')
      .in('booking_id', bookingIds);
    const checkoutMap = new Map(
      (checkouts || []).map((r: any) => [r.booking_id, r.check_out_timestamp]),
    );

    const cutoff =
      Date.now() -
      QrTrackingService.LIVE_UPDATE_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;
    const expired: any[] = [];
    const live: any[] = [];
    for (const row of candidates) {
      const checkoutAt = checkoutMap.get(row.booking_id);
      if (checkoutAt && new Date(checkoutAt).getTime() < cutoff)
        expired.push(row);
      else live.push(row);
    }

    if (expired.length > 0) {
      await adminClient.storage
        .from(QrTrackingService.LIVE_UPDATE_MEDIA_BUCKET)
        .remove(expired.map((r) => r.media_path));
      await adminClient
        .schema('qr_tracking')
        .from('live_updates')
        .delete()
        .in(
          'update_id',
          expired.map((r) => r.update_id),
        );
    }

    const signedUrlByPath = await createSignedUrlMap(
      adminClient.storage,
      QrTrackingService.LIVE_UPDATE_MEDIA_BUCKET,
      live.map((row: any) => row.media_path),
      600,
    );
    const enriched = live.map((row: any) => ({
      ...this.formatLiveUpdate(row),
      media_url: signedUrlByPath.get(row.media_path) || null,
    }));

    return { success: true, data: enriched };
  }

  private formatLiveUpdate(row: any) {
    return {
      update_id: row.update_id,
      booking_id: row.booking_id,
      pet_id: row.pet_id,
      title: row.title,
      caption: row.caption,
      sent_by: row.sent_by,
      created_at: row.created_at,
    };
  }

  // =====================================
  // PHOTO AI CHECK -- vision-model verification of Live Update photos.
  // Backend is the brain: the worker (Capstone-AI) only ever reports what it
  // saw via postPhotoCheckResult; every status-band/notify decision happens
  // here. Fail-open by construction -- nothing in createLiveUpdate/
  // listLiveUpdatesForPet depends on any of this, so disabling it (mode
  // 'off', or simply not running the worker) never blocks a real photo
  // upload or delivery to the owner.
  // =====================================

  private static readonly PHOTO_AI_PENDING_WINDOW_HOURS = 24;

  async getAiCheckSettings() {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('photo_ai_settings')
      .select('mode')
      .eq('id', 1)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    return { mode: data?.mode || 'off' };
  }

  async setAiCheckSettings(payload: { token: string; mode: string }) {
    if (!['off', 'shadow', 'on'].includes(payload.mode)) {
      throw new RpcException({
        statusCode: 400,
        message: "mode must be 'off', 'shadow', or 'on'.",
      });
    }

    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const adminClient = SupabaseFactory.createAdminClient();

    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('photo_ai_settings')
      .update({
        mode: payload.mode,
        updated_by: authUser.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
      .select('mode')
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Photo AI settings row is missing.',
      });

    return { success: true, status: data.mode };
  }

  // Consumed by the worker's own GET .../pending -- a bare array (not
  // {success,data}), confirmed directly against Capstone-AI's already-built
  // and tested poller.py/schemas.py, which parse this response as-is.
  async getPendingPhotoChecks(payload: { limit?: number }) {
    const adminClient = SupabaseFactory.createAdminClient();

    const { data: settings } = await adminClient
      .schema('qr_tracking')
      .from('photo_ai_settings')
      .select('mode')
      .eq('id', 1)
      .maybeSingle();
    if (!settings || settings.mode === 'off') return [];

    const limit = Math.min(Math.max(Number(payload.limit) || 10, 1), 50);
    const cutoff = new Date(
      Date.now() -
        QrTrackingService.PHOTO_AI_PENDING_WINDOW_HOURS * 60 * 60 * 1000,
    ).toISOString();

    // GAP FIX (found while building this): PendingPhotoCheck on the AI side
    // requires a real, non-null pet_id (strict Pydantic model, not
    // Optional) -- but live_updates.pet_id is nullable at the DB level
    // (createLiveUpdate accepts petId ?? null). A null-pet_id row would
    // crash the worker's own parsing. Excluded here rather than sent and
    // left to fail client-side -- a check with no known pet isn't useful
    // to verify against anyway.
    const { data: rows, error } = await adminClient
      .schema('qr_tracking')
      .from('live_updates')
      .select('update_id, booking_id, pet_id, title, media_path, created_at')
      .not('pet_id', 'is', null)
      .gte('created_at', cutoff)
      .order('created_at', { ascending: false })
      .limit(limit * 3);
    if (error) throw new RpcException(error.message);

    const candidates = rows || [];
    if (candidates.length === 0) return [];

    const { data: existingChecks, error: checksError } = await adminClient
      .schema('qr_tracking')
      .from('photo_ai_checks')
      .select('update_id')
      .in(
        'update_id',
        candidates.map((r: any) => r.update_id),
      );
    if (checksError) throw new RpcException(checksError.message);
    const alreadyChecked = new Set(
      (existingChecks || []).map((r: any) => r.update_id),
    );

    const pending = candidates
      .filter((r: any) => !alreadyChecked.has(r.update_id))
      .slice(0, limit);
    if (pending.length === 0) return [];

    const petIds = [...new Set(pending.map((r: any) => r.pet_id))];
    const { data: pets, error: petsError } = await adminClient
      .schema('core')
      .from('pets')
      .select('pet_id, species')
      .in('pet_id', petIds);
    if (petsError) throw new RpcException(petsError.message);
    const speciesByPetId = new Map(
      (pets || []).map((p: any) => [p.pet_id, p.species]),
    );

    const signedUrlByPath = await createSignedUrlMap(
      adminClient.storage,
      QrTrackingService.LIVE_UPDATE_MEDIA_BUCKET,
      pending.map((r: any) => r.media_path),
      600,
    );

    return pending
      .map((r: any) => ({
        update_id: r.update_id,
        booking_id: r.booking_id,
        pet_id: r.pet_id,
        pet_species: speciesByPetId.get(r.pet_id) || null,
        title: r.title,
        media_url: signedUrlByPath.get(r.media_path) || null,
        created_at: r.created_at,
      }))
      .filter((r: any) => r.media_url);
  }

  // Consumed by the worker's own POST .../result -- the one place a verdict
  // enters the system. The worker never computes a status itself; it only
  // ever sends the raw {match, confidence, observed, reason, model} it saw.
  async postPhotoCheckResult(payload: {
    update_id: string;
    match: boolean;
    confidence: number;
    observed: string;
    reason: string;
    model: string;
  }) {
    const { update_id, match, confidence, observed, reason, model } = payload;

    if (
      typeof confidence !== 'number' ||
      Number.isNaN(confidence) ||
      confidence < 0 ||
      confidence > 1
    ) {
      throw new RpcException({
        statusCode: 400,
        message: 'confidence must be a number between 0 and 1.',
      });
    }
    if (
      typeof observed !== 'string' ||
      observed.length === 0 ||
      observed.length > 120
    ) {
      throw new RpcException({
        statusCode: 400,
        message:
          'observed must be a non-empty string of at most 120 characters.',
      });
    }
    if (
      typeof reason !== 'string' ||
      reason.length === 0 ||
      reason.length > 200
    ) {
      throw new RpcException({
        statusCode: 400,
        message: 'reason must be a non-empty string of at most 200 characters.',
      });
    }
    if (typeof match !== 'boolean') {
      throw new RpcException({
        statusCode: 400,
        message: 'match must be a boolean.',
      });
    }

    const adminClient = SupabaseFactory.createAdminClient();

    const { data: liveUpdate, error: luError } = await adminClient
      .schema('qr_tracking')
      .from('live_updates')
      .select('update_id, booking_id, title')
      .eq('update_id', update_id)
      .maybeSingle();
    if (luError) throw new RpcException(luError.message);
    if (!liveUpdate)
      throw new RpcException({
        statusCode: 404,
        message: 'No such live update.',
      });

    const { data: settingsRow } = await adminClient
      .schema('qr_tracking')
      .from('photo_ai_settings')
      .select('mode')
      .eq('id', 1)
      .maybeSingle();
    // mode_at_check only ever records 'shadow'/'on' -- a result arriving
    // while mode is 'off' still gets scored and stored (the worker itself
    // already refuses to call /pending or /result at all while mode is
    // 'off', so this only matters if mode was flipped off mid-flight).
    const mode: 'shadow' | 'on' = settingsRow?.mode === 'on' ? 'on' : 'shadow';

    const status = mapPhotoAiStatus({ match, confidence, observed });

    const { data: existing, error: existingError } = await adminClient
      .schema('qr_tracking')
      .from('photo_ai_checks')
      .select('update_id')
      .eq('update_id', update_id)
      .maybeSingle();
    if (existingError) throw new RpcException(existingError.message);

    const row = {
      update_id,
      booking_id: liveUpdate.booking_id,
      title: liveUpdate.title,
      status,
      match,
      confidence,
      observed,
      reason,
      model,
      mode_at_check: mode,
    };

    if (existing) {
      const { error } = await adminClient
        .schema('qr_tracking')
        .from('photo_ai_checks')
        .update(row)
        .eq('update_id', update_id);
      if (error) throw new RpcException(error.message);
    } else {
      const { error } = await adminClient
        .schema('qr_tracking')
        .from('photo_ai_checks')
        .insert(row);
      if (error) throw new RpcException(error.message);
    }

    if (shouldNotifyFlagged(status, mode)) {
      const title = `Photo check flagged — update ${update_id}`;
      const body = `An AI check flagged a Live Update photo (booking ${liveUpdate.booking_id}) as a possible mismatch: ${reason}`;
      await this.ensureNotificationOnce(
        adminClient,
        'frontdesk',
        title,
        body,
        'Photo Checks',
      );
      await this.ensureNotificationOnce(
        adminClient,
        'bussowner',
        title,
        body,
        'Photo Checks',
      );
    }

    return { success: true, status };
  }

  async getAiCheckQueue(payload: {
    status?: string;
    from?: string;
    to?: string;
    page?: string;
    pageSize?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
      100,
    );

    let query = adminClient
      .schema('qr_tracking')
      .from('photo_ai_checks')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false });
    if (payload.status) query = query.eq('status', payload.status);
    if (payload.from) query = query.gte('created_at', payload.from);
    if (payload.to) query = query.lte('created_at', payload.to);

    const { data, error, count } = await rangeOrEmpty(query.range(from, to));
    if (error) throw new RpcException(error.message);

    return buildPaginatedResponse(data || [], page, pageSize, count || 0);
  }

  async reviewAiCheck(payload: {
    token: string;
    update_id: string;
    review_outcome: string;
  }) {
    if (!['confirmed_issue', 'false_alarm'].includes(payload.review_outcome)) {
      throw new RpcException({
        statusCode: 400,
        message: "review_outcome must be 'confirmed_issue' or 'false_alarm'.",
      });
    }

    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const adminClient = SupabaseFactory.createAdminClient();

    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('photo_ai_checks')
      .update({
        review_outcome: payload.review_outcome,
        reviewed_by: authUser.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('update_id', payload.update_id)
      .select('update_id')
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'No such photo check.',
      });

    return { success: true };
  }

  async getAiCheckReport(payload: { from?: string; to?: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    let query = adminClient
      .schema('qr_tracking')
      .from('photo_ai_checks')
      .select('status, review_outcome, created_at');
    if (payload.from) query = query.gte('created_at', payload.from);
    if (payload.to) query = query.lte('created_at', payload.to);

    const { data, error } = await query;
    if (error) throw new RpcException(error.message);

    const rows = data || [];
    const byStatus: Record<string, number> = {};
    for (const row of rows)
      byStatus[row.status] = (byStatus[row.status] || 0) + 1;
    const falseAlarms = rows.filter(
      (r: any) => r.review_outcome === 'false_alarm',
    ).length;
    const confirmedIssues = rows.filter(
      (r: any) => r.review_outcome === 'confirmed_issue',
    ).length;

    return {
      success: true,
      data: {
        total: rows.length,
        by_status: byStatus,
        confirmed_issues: confirmedIssues,
        false_alarms: falseAlarms,
      },
    };
  }

  // Attaches ai_check ONLY for roles 1/2 -- enforced here (an explicit
  // allow-list on the role actually making the call), not left to the
  // gateway alone, so a future gateway route that forgets the role check
  // can never leak this to roles 3/4/5 through this shared method.
  async listLiveUpdatesForPetWithAiCheck(payload: {
    token: string;
    petId: string;
    roleId: number;
  }) {
    const base = await this.listLiveUpdatesForPet(payload);
    if (![1, 2].includes(payload.roleId) || !base.success) return base;

    const updateIds = base.data.map((d: any) => d.update_id);
    if (updateIds.length === 0) return base;

    const adminClient = SupabaseFactory.createAdminClient();
    const { data: checks, error } = await adminClient
      .schema('qr_tracking')
      .from('photo_ai_checks')
      .select('update_id, status, confidence, reason')
      .in('update_id', updateIds);
    if (error) throw new RpcException(error.message);

    const checkByUpdateId = new Map(
      (checks || []).map((c: any) => [
        c.update_id,
        { status: c.status, confidence: c.confidence, reason: c.reason },
      ]),
    );
    return {
      success: true,
      data: base.data.map((d: any) => ({
        ...d,
        ai_check: checkByUpdateId.get(d.update_id) || null,
      })),
    };
  }

  // =====================================
  // SPRINT 6: FEEDBACK & REPORTS
  // =====================================

  // GAP FIX: this never verified the caller actually owned the booking
  // behind service_request_id — any authenticated caller could attribute
  // feedback to themselves for any service_request_id they could learn.
  // Now: self-submission requires the caller to own the booking;
  // Front Desk/Business Owner can instead supply on_behalf_of_owner_id,
  // which is verified against the booking's real owner before being
  // trusted — not just taken on the caller's word. Pet Owner may not use
  // on_behalf_of_owner_id at all (business decision: would otherwise let
  // a Pet Owner who doesn't own this booking impersonate the real owner
  // simply by supplying their id).
  async submitFeedback(payload: {
    token: string;
    roleId?: number;
    service_request_id: string;
    rating: number;
    comments: string;
    on_behalf_of_owner_id?: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const authUser = await verifySupabaseUserRpc(client);

    const { data: request, error: reqError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('pet_id, booking_id, status')
      .eq('request_id', payload.service_request_id)
      .single();

    if (reqError || !request)
      throw new RpcException({
        statusCode: 404,
        message: 'Invalid Service Request ID',
      });

    // GAP FIX: no server-side check existed at all — only the frontend's
    // "Leave Feedback" gate prevented premature submission, bypassable by
    // any direct API call. Feedback is only meaningful once the service
    // actually happened.
    if (request.status !== 'completed' && request.status !== 'closed') {
      throw new RpcException({
        statusCode: 409,
        message:
          'Feedback can only be submitted once this service has been completed.',
      });
    }

    const { data: booking, error: bookingError } = await client
      .schema('booking')
      .from('bookings')
      .select('owner_id')
      .eq('booking_id', request.booking_id)
      .maybeSingle();

    if (bookingError || !booking)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found for this service request.',
      });

    let ownerId: string;
    if (payload.on_behalf_of_owner_id) {
      if (payload.roleId === 4) {
        throw new RpcException({
          statusCode: 403,
          message:
            'Pet Owner cannot submit feedback on behalf of another customer.',
        });
      }
      if (payload.on_behalf_of_owner_id !== booking.owner_id) {
        throw new RpcException({
          statusCode: 403,
          message:
            'on_behalf_of_owner_id does not match the real owner of this booking.',
        });
      }
      ownerId = payload.on_behalf_of_owner_id;
    } else {
      if (authUser.id !== booking.owner_id) {
        throw new RpcException({
          statusCode: 403,
          message: 'You can only submit feedback for your own bookings.',
        });
      }
      ownerId = authUser.id;
    }

    const { data, error } = await client
      .schema('qr_tracking')
      .from('feedback')
      .insert({
        service_request_id: payload.service_request_id,
        owner_id: ownerId,
        pet_id: request.pet_id,
        rating: payload.rating,
        comments: payload.comments,
      })
      .select()
      .single();

    if (error) throw new RpcException(error.message);

    return {
      success: true,
      feedback_id: data.feedback_id,
      message: 'Thank you for your feedback! ITIL loop closed.',
    };
  }

  async getFeedback(payload: { token: string; limit: number }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: feedbackList, error } = await client
      .schema('qr_tracking')
      .from('feedback')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(payload.limit);

    if (error) throw new RpcException(error.message);

    const safeFeedbackList = feedbackList || [];
    const petIds = [...new Set(safeFeedbackList.map((f: any) => f.pet_id))];
    const ownerIds = [...new Set(safeFeedbackList.map((f: any) => f.owner_id))];

    const { data: pets } = await client
      .schema('core')
      .from('pets')
      .select('pet_id, name')
      .in('pet_id', petIds);
    const { data: owners } = await client
      .schema('core')
      .from('users')
      .select('user_id, name')
      .in('user_id', ownerIds);

    const petMap = new Map(
      ((pets as any[]) || []).map((p: any) => [p.pet_id, p.name]),
    );
    const ownerMap = new Map(
      ((owners as any[]) || []).map((o: any) => [o.user_id, o.name]),
    );

    const formattedData = safeFeedbackList.map((f: any) => ({
      feedback_id: f.feedback_id,
      pet_name: petMap.get(f.pet_id) || 'Unknown Pet',
      owner_name: ownerMap.get(f.owner_id) || 'Unknown Owner',
      rating: f.rating,
      comments: f.comments,
      submitted_at: f.created_at,
    }));

    return { success: true, data: formattedData };
  }

  async getDailyActivity(payload: { token: string; target_date: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const startOfDay = `${payload.target_date}T00:00:00.000Z`;
    const endOfDay = `${payload.target_date}T23:59:59.999Z`;

    const { data: logs, error } = await client
      .schema('qr_tracking')
      .from('activity_logs')
      .select('*')
      .gte('timestamp', startOfDay)
      .lte('timestamp', endOfDay);

    if (error) throw new RpcException(error.message);

    const safeLogs = logs || [];

    const petIds = [...new Set(safeLogs.map((l: any) => l.pet_id))];
    const staffIds = [...new Set(safeLogs.map((l: any) => l.logged_by))];

    const { data: pets } = await client
      .schema('core')
      .from('pets')
      .select('pet_id, name')
      .in('pet_id', petIds);
    const { data: staff } = await client
      .schema('core')
      .from('users')
      .select('user_id, name')
      .in('user_id', staffIds);

    const petMap = new Map(
      ((pets as any[]) || []).map((p: any) => [p.pet_id, p.name]),
    );
    const staffMap = new Map(
      ((staff as any[]) || []).map((s: any) => [s.user_id, s.name]),
    );

    const formattedData = safeLogs.map((log: any) => ({
      log_id: log.log_id,
      time: log.timestamp,
      pet_name: petMap.get(log.pet_id) || 'Unknown Pet',
      activity_type: log.activity_type,
      logged_by: staffMap.get(log.logged_by) || 'Attendant',
    }));

    return {
      success: true,
      report_date: payload.target_date,
      total_activities_logged: formattedData.length,
      data: formattedData,
    };
  }

  async getSlaCompliance(payload: {
    token: string;
    month: string;
    year: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const yearNum = Number.parseInt(payload.year, 10);
    const monthNum = Number.parseInt(payload.month, 10);

    const startDate = new Date(yearNum, monthNum - 1, 1).toISOString();
    const endDate = new Date(
      yearNum,
      monthNum,
      0,
      23,
      59,
      59,
      999,
    ).toISOString();

    const { data: requests, error } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('*')
      .gte('created_at', startDate)
      .lte('created_at', endDate);

    if (error) throw new RpcException(error.message);

    let slaMet = 0;
    let slaBreached = 0;
    const breachedData: any[] = [];

    const petMap = new Map();
    const allPetIds = [...new Set((requests || []).map((r: any) => r.pet_id))];
    if (allPetIds.length > 0) {
      const { data: pets } = await client
        .schema('core')
        .from('pets')
        .select('pet_id, name')
        .in('pet_id', allPetIds);
      (pets || []).forEach((p: any) => petMap.set(p.pet_id, p.name));
    }

    (requests || []).forEach((req: any) => {
      if (!req.check_in_timestamp) {
        slaBreached++;
        breachedData.push({
          request_id: req.request_id,
          pet_name: petMap.get(req.pet_id),
          breach_reason: 'Never checked in',
        });
        return;
      }

      const createdTime = new Date(req.created_at).getTime();
      const checkInTime = new Date(req.check_in_timestamp).getTime();
      const timeDiffMs = checkInTime - createdTime;

      if (timeDiffMs <= 120000) {
        slaMet++;
      } else {
        slaBreached++;
        breachedData.push({
          request_id: req.request_id,
          pet_name: petMap.get(req.pet_id),
          breach_reason: `Check-in exceeded 2 minutes (${Math.floor(timeDiffMs / 60000)} mins)`,
        });
      }
    });

    const total = slaMet + slaBreached;
    const complianceRate = total === 0 ? 100 : (slaMet / total) * 100;

    return {
      success: true,
      period: `${payload.month}/${payload.year}`,
      total_service_requests: total,
      sla_met_count: slaMet,
      sla_breached_count: slaBreached,
      compliance_rate_percentage: Number.parseFloat(complianceRate.toFixed(1)),
      data: breachedData,
    };
  }

  // GAP FIX: companion to getSlaCompliance above, but a different metric,
  // not an extension of it -- that one measures check-in timeliness
  // per-service-request. This measures, per booking, whether the one
  // real "update" (photo) step every routine generates was ever actually
  // fulfilled with a real Live Update, now that setRoutineCompletion
  // enforces it going forward. A booking never checked in has no routine
  // in progress at all, so (same reasoning as getSlaCompliance's "Never
  // checked in" case) it's excluded here rather than counted as a breach
  // of a task that was never reachable.
  async getPhotoTaskCompliance(payload: {
    token: string;
    month: string;
    year: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const yearNum = Number.parseInt(payload.year, 10);
    const monthNum = Number.parseInt(payload.month, 10);
    const startDate = new Date(yearNum, monthNum - 1, 1).toISOString();
    const endDate = new Date(
      yearNum,
      monthNum,
      0,
      23,
      59,
      59,
      999,
    ).toISOString();

    const { data: requests, error } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('request_id, booking_id, pet_id')
      .gte('created_at', startDate)
      .lte('created_at', endDate)
      .not('check_in_timestamp', 'is', null);
    if (error) throw new RpcException(error.message);

    const checkedInRequests = requests || [];
    const bookingIds = [
      ...new Set(
        checkedInRequests.map((r: any) => r.booking_id).filter(Boolean),
      ),
    ];

    const liveUpdateBookingIds = new Set<string>();
    if (bookingIds.length > 0) {
      const { data: updates, error: updatesError } = await client
        .schema('qr_tracking')
        .from('live_updates')
        .select('booking_id')
        .in('booking_id', bookingIds);
      if (updatesError) throw new RpcException(updatesError.message);
      (updates || []).forEach((u: any) =>
        liveUpdateBookingIds.add(u.booking_id),
      );
    }

    const petMap = new Map();
    const allPetIds = [...new Set(checkedInRequests.map((r: any) => r.pet_id))];
    if (allPetIds.length > 0) {
      const { data: pets } = await client
        .schema('core')
        .from('pets')
        .select('pet_id, name')
        .in('pet_id', allPetIds);
      (pets || []).forEach((p: any) => petMap.set(p.pet_id, p.name));
    }

    let met = 0;
    let breached = 0;
    const breachedData: any[] = [];
    checkedInRequests.forEach((req: any) => {
      if (liveUpdateBookingIds.has(req.booking_id)) {
        met++;
      } else {
        breached++;
        breachedData.push({
          booking_id: req.booking_id,
          pet_name: petMap.get(req.pet_id),
          breach_reason: 'No Live Update photo sent for this booking',
        });
      }
    });

    const total = met + breached;
    const complianceRate = total === 0 ? 100 : (met / total) * 100;

    return {
      success: true,
      period: `${payload.month}/${payload.year}`,
      total_bookings: total,
      photo_task_met_count: met,
      photo_task_breached_count: breached,
      compliance_rate_percentage: Number.parseFloat(complianceRate.toFixed(1)),
      data: breachedData,
    };
  }

  async getExecutiveDashboard(payload: {
    token: string;
    roleId?: number;
    month: string;
    year: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    // GAP FIX: confirmed live — billing.invoices, inventory.orders, and
    // booking.bookings only grant Business Owner read access via RLS, not
    // Manager (a Manager-scoped read silently returned zero rows, not an
    // error, same silent-filter pattern found elsewhere this session).
    // These overview queries are aggregate sums/counts, not raw record
    // exposure, and access is already fully gated by this endpoint's own
    // @Roles(1, 5) — so they use the admin client rather than opening a
    // new round of per-table RLS policies for role 5. The three deeper
    // financial helpers below stay on the user-scoped client, unchanged,
    // since they're skipped entirely for Manager anyway.
    const overviewClient = SupabaseFactory.createAdminClient();

    const yearNum = Number.parseInt(payload.year, 10);
    const monthNum = Number.parseInt(payload.month, 10);

    const startOfMonth = new Date(yearNum, monthNum - 1, 1).toISOString();
    const endOfMonth = new Date(
      yearNum,
      monthNum,
      0,
      23,
      59,
      59,
      999,
    ).toISOString();

    const { count: activeCount } = await overviewClient
      .schema('qr_tracking')
      .from('service_requests')
      .select('*', { count: 'exact', head: true })
      .in('status', ['checked_in', 'under_care']);

    const { data: feedbackData } = await overviewClient
      .schema('qr_tracking')
      .from('feedback')
      .select('rating');
    let avgRating = 0;
    if (feedbackData && feedbackData.length > 0) {
      const sum = feedbackData.reduce(
        (acc: number, curr: any) => acc + curr.rating,
        0,
      );
      avgRating = sum / feedbackData.length;
    }

    const { count: previousClients } = await overviewClient
      .schema('core')
      .from('users')
      .select('*', { count: 'exact', head: true })
      .eq('role_id', 4)
      .lt('created_at', startOfMonth);

    const { count: newClients } = await overviewClient
      .schema('core')
      .from('users')
      .select('*', { count: 'exact', head: true })
      .eq('role_id', 4)
      .gte('created_at', startOfMonth)
      .lte('created_at', endOfMonth);

    // GAP FIX: Total Revenue / Total Bookings / Avg. Order Value — these 3
    // cards existed in BussOwnerView.jsx's design from the start but had
    // no backend data behind them. Revenue combines both real transaction
    // sources: billing.invoices (service payments, counted Paid only —
    // matches when payBill actually records revenue) and inventory.orders
    // (shop purchases, counted non-cancelled — checkout has no separate
    // payment-confirmation step, so "placed and not cancelled" is this
    // system's equivalent of a committed sale). total_bookings uses
    // booking_date (bookings scheduled FOR this month), not created_at
    // (when submitted) — matches what "this month's bookings" means for a
    // pet hotel's calendar. average_order_value = combined revenue over
    // combined transaction count (paid invoices + non-cancelled orders),
    // not over total_bookings — a booking isn't itself a priced
    // transaction, its downstream invoice is.
    const { data: invoices } = await overviewClient
      .schema('billing')
      .from('invoices')
      .select('total_amount, service_request_id')
      .eq('payment_status', 'Paid')
      .gte('created_at', startOfMonth)
      .lte('created_at', endOfMonth);

    // GAP FIX: orders now gate revenue on payment_status = 'paid' instead
    // of "not cancelled" — manual payment-proof review means a placed
    // order is no longer automatically a committed sale. Existing
    // historical orders were backfilled to payment_status='paid' for
    // every non-cancelled row in db/14, so this is a like-for-like swap
    // for everything before this feature shipped, not a regression.
    const { data: orders } = await overviewClient
      .schema('inventory')
      .from('orders')
      .select('total')
      .eq('payment_status', 'paid')
      .gte('created_at', startOfMonth)
      .lte('created_at', endOfMonth);

    // GAP FIX (superseded same-day design): a booking's full price is
    // now recognized as revenue exactly once, in full (total_price), at
    // the moment its service request actually completes — not via its
    // reservation-fee payment proof. The fee itself (fixed, collected
    // upfront) is a secured deposit, never separately counted — it's
    // already folded into total_price. 'closed' included alongside
    // 'completed' since other revenue-adjacent code in this file
    // already treats both as terminal (see the getAllPets-era pattern
    // at the getLandingHighlights/avgRating section below).
    const { data: completedRequests } = await overviewClient
      .schema('qr_tracking')
      .from('service_requests')
      .select('booking_id')
      .in('status', ['completed', 'closed'])
      .not('booking_id', 'is', null)
      .gte('check_out_timestamp', startOfMonth)
      .lte('check_out_timestamp', endOfMonth);

    const completedBookingIds = [
      ...new Set((completedRequests || []).map((r: any) => r.booking_id)),
    ];
    const { data: completedBookings } = completedBookingIds.length
      ? await overviewClient
          .schema('booking')
          .from('bookings')
          .select('booking_id, total_price, discount_status, discount_amount')
          .in('booking_id', completedBookingIds)
          .not('total_price', 'is', null)
      : { data: [] as any[] };

    const lastDayOfMonth = new Date(yearNum, monthNum, 0).getDate();
    const { count: totalBookings } = await overviewClient
      .schema('booking')
      .from('bookings')
      .select('*', { count: 'exact', head: true })
      .gte(
        'booking_date',
        `${payload.year}-${String(monthNum).padStart(2, '0')}-01`,
      )
      .lte(
        'booking_date',
        `${payload.year}-${String(monthNum).padStart(2, '0')}-${String(lastDayOfMonth).padStart(2, '0')}`,
      );

    const invoiceRevenue = (invoices || []).reduce(
      (sum: number, i: any) => sum + (Number(i.total_amount) || 0),
      0,
    );
    const orderRevenue = (orders || []).reduce(
      (sum: number, o: any) => sum + (Number(o.total) || 0),
      0,
    );
    const completedBookingRevenue = (completedBookings || []).reduce(
      (sum: number, b: any) => sum + this.netBookingTotal(b),
      0,
    );
    const totalRevenue =
      invoiceRevenue + orderRevenue + completedBookingRevenue;
    const transactionCount =
      (invoices?.length || 0) +
      (orders?.length || 0) +
      (completedBookings?.length || 0);
    const averageOrderValue =
      transactionCount > 0 ? totalRevenue / transactionCount : 0;

    // GAP FIX: Manager (role_id 5) was added to this endpoint's @Roles,
    // but only for the operational overview — confirmed business decision.
    // monthly_revenue_trend/revenue_breakdown/top_products are deeper
    // financial/strategic detail (revenue by category, revenue over time,
    // which products sell) that stays Business-Owner-only, even for a
    // Manager token calling this endpoint directly — not just hidden in
    // the frontend. Skipped entirely for Manager, not just stripped after
    // computing, so there's no wasted work either.
    const isFinancialDetailAllowed = payload.roleId !== 5;
    const revenueBreakdown = isFinancialDetailAllowed
      ? await this.computeRevenueBreakdown(
          client,
          invoices || [],
          completedBookings || [],
          orderRevenue,
          totalRevenue,
        )
      : [];
    const monthlyRevenueTrend = isFinancialDetailAllowed
      ? await this.computeMonthlyRevenueTrend(client, yearNum, monthNum)
      : [];
    const topProducts = isFinancialDetailAllowed
      ? await this.computeTopProducts(client, startOfMonth, endOfMonth)
      : [];
    const monthlyTrend = await this.computeWeeklyTrend(
      overviewClient,
      startOfMonth,
      endOfMonth,
    );

    return {
      success: true,
      period: `${payload.month}/${payload.year}`,
      overview: {
        total_active_pets_today: activeCount || 0,
        average_customer_rating: Number.parseFloat(avgRating.toFixed(1)),
        previous_clients_count: previousClients || 0,
        new_clients_this_month: newClients || 0,
        total_revenue: Number.parseFloat(totalRevenue.toFixed(2)),
        total_bookings: totalBookings || 0,
        average_order_value: Number.parseFloat(averageOrderValue.toFixed(2)),
      },
      monthly_trend: monthlyTrend,
      monthly_revenue_trend: monthlyRevenueTrend,
      revenue_breakdown: revenueBreakdown,
      top_products: topProducts,
    };
  }

  // Fetches rows for a long id list in chunks of 150 (keeps each .in() URL
  // under undici's header limit). Chunks run in parallel instead of one
  // awaited request per loop iteration. Callers aggregate the rows, so the
  // order of the combined result does not matter.
  private async fetchInChunks(
    client: any,
    schema: string,
    table: string,
    select: string,
    column: string,
    ids: any[],
  ): Promise<any[]> {
    const CHUNK_SIZE = 150;
    const chunks: any[][] = [];
    for (let i = 0; i < ids.length; i += CHUNK_SIZE)
      chunks.push(ids.slice(i, i + CHUNK_SIZE));

    const results = await Promise.all(
      chunks.map(async (chunk) => {
        const { data, error } = await client
          .schema(schema)
          .from(table)
          .select(select)
          .in(column, chunk);
        if (error) throw new RpcException(error.message);
        return data || [];
      }),
    );
    return ([] as any[]).concat(...results);
  }

  // GAP FIX: revenue_breakdown — real category attribution, not invented.
  // invoices only carry service_request_id, not a service type, so this
  // walks the real chain: invoice -> service_request -> booking ->
  // service_type_id -> name (same SERVICE_TYPE_NAMES values as
  // booking.service.ts; duplicated here since no shared constants file
  // exists across apps yet — same reasoning as that file's own copy).
  // Shop is its own slice since shop orders never go through billing.
  // GAP FIX: revenue must reflect what was actually collected, not the
  // pre-discount sticker price — total_price is never overwritten by an
  // approved discount (business decision), so every revenue read site has
  // to net it out here instead.
  private netBookingTotal(b: {
    total_price: number;
    discount_status?: string | null;
    discount_amount?: number | null;
  }): number {
    const total = Number(b.total_price) || 0;
    if (b.discount_status === 'approved')
      return total - (Number(b.discount_amount) || 0);
    return total;
  }

  private async computeRevenueBreakdown(
    client: any,
    invoices: any[],
    completedBookings: any[],
    orderRevenue: number,
    totalRevenue: number,
  ) {
    const serviceRequestIds = [
      ...new Set(
        invoices.map((i: any) => i.service_request_id).filter(Boolean),
      ),
    ];
    const invoiceRequests = await this.fetchInChunks(
      client,
      'qr_tracking',
      'service_requests',
      'request_id, booking_id',
      'request_id',
      serviceRequestIds,
    );
    const requestToBooking = new Map(
      invoiceRequests.map((r: any) => [r.request_id, r.booking_id]),
    );

    // Completed bookings' total_price is attributed to the same category
    // as a walk-in invoice would be (grooming/boarding/etc.) — recognized
    // at completion instead of at pickup doesn't make it a different kind
    // of revenue, so it's folded into the same categoryRevenue buckets
    // below rather than its own slice (keeps percentages summing to the
    // real totalRevenue instead of silently undercounting it).
    const categoryBookingIds = [
      ...new Set(
        [
          ...requestToBooking.values(),
          ...completedBookings.map((b: any) => b.booking_id),
        ].filter(Boolean),
      ),
    ];
    const categoryBookings = await this.fetchInChunks(
      client,
      'booking',
      'bookings',
      'booking_id, service_type_id',
      'booking_id',
      categoryBookingIds,
    );
    const bookingToServiceType = new Map(
      categoryBookings.map((b: any) => [b.booking_id, b.service_type_id]),
    );

    const categoryRevenue: { [category: string]: number } = {};
    for (const inv of invoices) {
      const bookingId = requestToBooking.get(inv.service_request_id);
      const serviceTypeId = bookingId
        ? bookingToServiceType.get(bookingId)
        : null;
      const category = serviceTypeId
        ? QrTrackingService.SERVICE_TYPE_NAMES[serviceTypeId] ||
          String(serviceTypeId)
        : 'unknown';
      categoryRevenue[category] =
        (categoryRevenue[category] || 0) + (Number(inv.total_amount) || 0);
    }
    for (const booking of completedBookings) {
      const serviceTypeId = bookingToServiceType.get(booking.booking_id);
      const category = serviceTypeId
        ? QrTrackingService.SERVICE_TYPE_NAMES[serviceTypeId] ||
          String(serviceTypeId)
        : 'unknown';
      categoryRevenue[category] =
        (categoryRevenue[category] || 0) + this.netBookingTotal(booking);
    }
    if (orderRevenue > 0) categoryRevenue['shop'] = orderRevenue;

    return Object.entries(categoryRevenue)
      .filter(([, amount]) => amount > 0)
      .map(([category, amount]) => ({
        category,
        amount: Math.round(amount * 100) / 100,
        percentage:
          totalRevenue > 0
            ? Math.round((amount / totalRevenue) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }

  // GAP FIX: monthly_revenue_trend — 6-month trailing window ending at
  // the requested month, same paid-invoice + non-cancelled-order revenue
  // logic as total_revenue, bucketed per month. Two wide queries +
  // in-memory bucketing, not 12 narrow ones.
  private async computeMonthlyRevenueTrend(
    client: any,
    yearNum: number,
    monthNum: number,
  ) {
    const trendStart = new Date(yearNum, monthNum - 6, 1);
    const trendEnd = new Date(yearNum, monthNum, 0, 23, 59, 59, 999);

    const { data: trendInvoices } = await client
      .schema('billing')
      .from('invoices')
      .select('total_amount, created_at')
      .eq('payment_status', 'Paid')
      .gte('created_at', trendStart.toISOString())
      .lte('created_at', trendEnd.toISOString());

    const { data: trendOrders } = await client
      .schema('inventory')
      .from('orders')
      .select('total, created_at')
      .eq('payment_status', 'paid')
      .gte('created_at', trendStart.toISOString())
      .lte('created_at', trendEnd.toISOString());

    // Same completed-booking revenue recognition as total_revenue above:
    // a booking's full total_price counts once, when its service request
    // completes — bucketed by check_out_timestamp, the real completion
    // moment.
    const { data: trendCompletedRequests } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('booking_id, check_out_timestamp')
      .in('status', ['completed', 'closed'])
      .not('booking_id', 'is', null)
      .gte('check_out_timestamp', trendStart.toISOString())
      .lte('check_out_timestamp', trendEnd.toISOString());

    const trendBookingIds = [
      ...new Set((trendCompletedRequests || []).map((r: any) => r.booking_id)),
    ];
    const { data: trendCompletedBookingRows } = trendBookingIds.length
      ? await client
          .schema('booking')
          .from('bookings')
          .select('booking_id, total_price, discount_status, discount_amount')
          .in('booking_id', trendBookingIds)
          .not('total_price', 'is', null)
      : { data: [] as any[] };
    const bookingPriceById = new Map(
      (trendCompletedBookingRows || []).map((b: any) => [
        b.booking_id,
        this.netBookingTotal(b),
      ]),
    );
    const trendCompletedBookings = (trendCompletedRequests || []).map(
      (r: any) => ({
        amount: bookingPriceById.get(r.booking_id) || 0,
        check_out_timestamp: r.check_out_timestamp,
      }),
    );

    const sumInMonth = (
      rows: any[],
      valueField: string,
      dateField: string,
      year: number,
      month: number,
    ) =>
      (rows || [])
        .filter((row: any) => {
          const d = new Date(row[dateField]);
          return d.getFullYear() === year && d.getMonth() === month;
        })
        .reduce(
          (sum: number, row: any) => sum + (Number(row[valueField]) || 0),
          0,
        );

    const monthLabels = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const monthlyRevenueTrend = [];
    for (let i = 5; i >= 0; i--) {
      const bucketDate = new Date(yearNum, monthNum - 1 - i, 1);
      const bucketYear = bucketDate.getFullYear();
      const bucketMonth = bucketDate.getMonth();

      const invSum = sumInMonth(
        trendInvoices || [],
        'total_amount',
        'created_at',
        bucketYear,
        bucketMonth,
      );
      const ordSum = sumInMonth(
        trendOrders || [],
        'total',
        'created_at',
        bucketYear,
        bucketMonth,
      );
      const completedSum = sumInMonth(
        trendCompletedBookings,
        'amount',
        'check_out_timestamp',
        bucketYear,
        bucketMonth,
      );

      monthlyRevenueTrend.push({
        month: monthLabels[bucketMonth],
        year: bucketYear,
        amount: Math.round((invSum + ordSum + completedSum) * 100) / 100,
      });
    }
    return monthlyRevenueTrend;
  }

  // GAP FIX: Top Products — real shop product sales for the period, not
  // invented. Aggregates inventory.order_items by item_id, scoped to
  // orders CREATED within this month/year (same window as everything
  // else here), resolves names via inventory.inventory. Uses the
  // caller's own user-scoped client (confirmed live: the admin/
  // service-role client actually lacks a GRANT on order_items — the
  // authenticated-user path already works, same as checkout/
  // getCustomerPurchasePatterns use elsewhere). Sorted by quantity sold
  // descending, top 5 — FE can slice further if it only wants 3.
  private async computeTopProducts(
    client: any,
    startOfMonth: string,
    endOfMonth: string,
  ) {
    const { data: monthOrders } = await client
      .schema('inventory')
      .from('orders')
      .select('order_id')
      .eq('payment_status', 'paid')
      .gte('created_at', startOfMonth)
      .lte('created_at', endOfMonth);

    const monthOrderIds = (monthOrders || []).map((o: any) => o.order_id);
    const monthOrderItems = await this.fetchInChunks(
      client,
      'inventory',
      'order_items',
      'item_id, quantity, subtotal',
      'order_id',
      monthOrderIds,
    );

    const productStats = new Map<
      string,
      { quantity: number; revenue: number }
    >();
    for (const row of monthOrderItems) {
      const stat = productStats.get(row.item_id) || { quantity: 0, revenue: 0 };
      stat.quantity += Number(row.quantity) || 0;
      stat.revenue += Number(row.subtotal) || 0;
      productStats.set(row.item_id, stat);
    }

    const productNameRows = await this.fetchInChunks(
      client,
      'inventory',
      'inventory',
      'item_id, name',
      'item_id',
      [...productStats.keys()],
    );
    const productNameMap = new Map(
      productNameRows.map((p: any) => [p.item_id, p.name]),
    );

    return [...productStats.entries()]
      .map(([itemId, stat]) => ({
        item_id: itemId,
        name: productNameMap.get(itemId) || 'Unknown Item',
        quantity_sold: stat.quantity,
        revenue: Math.round(stat.revenue * 100) / 100,
      }))
      .sort((a, b) => b.quantity_sold - a.quantity_sold)
      .slice(0, 5);
  }

  // Weekly completed-service counts for the month, bucketed into four
  // 7-day windows, with the inventory cost estimate per week.
  private async computeWeeklyTrend(
    client: any,
    startOfMonth: string,
    endOfMonth: string,
  ) {
    const { data: monthRequests } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('created_at')
      .in('status', ['completed', 'closed'])
      .gte('created_at', startOfMonth)
      .lte('created_at', endOfMonth);

    const weeklyData = {
      'Week 1': 0,
      'Week 2': 0,
      'Week 3': 0,
      'Week 4': 0,
    };

    (monthRequests || []).forEach((req: any) => {
      const date = new Date(req.created_at);
      const day = date.getDate();
      if (day <= 7) weeklyData['Week 1']++;
      else if (day <= 14) weeklyData['Week 2']++;
      else if (day <= 21) weeklyData['Week 3']++;
      else weeklyData['Week 4']++;
    });

    return [
      {
        week: 'Week 1',
        completed_services: weeklyData['Week 1'],
        inventory_cost_estimate: weeklyData['Week 1'] * 5.5,
      },
      {
        week: 'Week 2',
        completed_services: weeklyData['Week 2'],
        inventory_cost_estimate: weeklyData['Week 2'] * 5.5,
      },
      {
        week: 'Week 3',
        completed_services: weeklyData['Week 3'],
        inventory_cost_estimate: weeklyData['Week 3'] * 5.5,
      },
      {
        week: 'Week 4',
        completed_services: weeklyData['Week 4'],
        inventory_cost_estimate: weeklyData['Week 4'] * 5.5,
      },
    ];
  }

  // =====================================
  // FACILITY CARE SCHEDULE
  // Replaces Capstone-Frontend's utils/facilityCareStore.js (localStorage
  // only, per its own header comment — "kept in localStorage until the
  // backend has an endpoint for it"). Field names mirror that file's
  // CARE_TYPES / ASSIGNEES / DEFAULT_TASKS shape; snake_case over the wire
  // like every other endpoint in this codebase, translated by the FE's
  // own service layer the same way booking/inventory responses already are.
  // =====================================

  private static readonly CARE_FREQUENCIES = [
    'daily',
    'weekly',
    'monthly',
    'once',
  ];

  // Business rule: which fields a frequency requires, enforced here rather
  // than in the DTO — easier to read as one place than scattered
  // @ValidateIf conditions, and matches how this codebase already does
  // cross-field checks (e.g. the booking ownership check in
  // booking.service.ts).
  private validateCareTaskFrequency(task: any) {
    if (!QrTrackingService.CARE_FREQUENCIES.includes(task.frequency)) {
      throw new RpcException({
        statusCode: 400,
        message: `frequency must be one of ${QrTrackingService.CARE_FREQUENCIES.join(', ')}.`,
      });
    }
    if (
      task.frequency === 'weekly' &&
      (!Array.isArray(task.weekdays) || task.weekdays.length === 0)
    ) {
      throw new RpcException({
        statusCode: 400,
        message:
          'weekdays is required (and non-empty) when frequency is weekly.',
      });
    }
    if (
      task.frequency === 'monthly' &&
      (task.day_of_month == null ||
        task.every_months == null ||
        !task.start_date)
    ) {
      throw new RpcException({
        statusCode: 400,
        message:
          'day_of_month, every_months and start_date are all required when frequency is monthly.',
      });
    }
    if (task.frequency === 'once' && !task.once_date) {
      throw new RpcException({
        statusCode: 400,
        message: 'once_date is required when frequency is once.',
      });
    }
  }

  private formatCareTask(row: any) {
    return {
      task_id: row.task_id,
      type: row.type,
      title: row.title,
      area: row.area,
      assignee: row.assignee,
      time:
        typeof row.time_of_day === 'string'
          ? row.time_of_day.slice(0, 5)
          : row.time_of_day,
      frequency: row.frequency,
      weekdays: row.weekdays ?? undefined,
      day_of_month: row.day_of_month,
      every_months: row.every_months,
      start_date: row.start_date,
      once_date: row.once_date,
      notes: row.notes,
      created_by: row.created_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  async listCareTasks(payload: { token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('facility')
      .from('care_tasks')
      .select('*')
      .order('time_of_day', { ascending: true });
    if (error) throw new RpcException(error.message);
    return {
      success: true,
      data: (data || []).map((row: any) => this.formatCareTask(row)),
    };
  }

  async createCareTask(payload: { token: string; task: any }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    this.validateCareTaskFrequency(payload.task);

    const { data, error } = await client
      .schema('facility')
      .from('care_tasks')
      .insert({
        type: payload.task.type,
        title: payload.task.title,
        area: payload.task.area,
        assignee: payload.task.assignee,
        time_of_day: payload.task.time,
        frequency: payload.task.frequency,
        weekdays: payload.task.weekdays ?? null,
        day_of_month: payload.task.day_of_month ?? null,
        every_months: payload.task.every_months ?? null,
        start_date: payload.task.start_date ?? null,
        once_date: payload.task.once_date ?? null,
        notes: payload.task.notes ?? null,
        created_by: authUser.id,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data: this.formatCareTask(data) };
  }

  async updateCareTask(payload: { token: string; taskId: string; task: any }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    this.validateCareTaskFrequency(payload.task);

    const { data, error } = await client
      .schema('facility')
      .from('care_tasks')
      .update({
        type: payload.task.type,
        title: payload.task.title,
        area: payload.task.area,
        assignee: payload.task.assignee,
        time_of_day: payload.task.time,
        frequency: payload.task.frequency,
        weekdays: payload.task.weekdays ?? null,
        day_of_month: payload.task.day_of_month ?? null,
        every_months: payload.task.every_months ?? null,
        start_date: payload.task.start_date ?? null,
        once_date: payload.task.once_date ?? null,
        notes: payload.task.notes ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('task_id', payload.taskId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Care task not found.',
      });
    return { success: true, data: this.formatCareTask(data) };
  }

  // GAP FIX: silent-success-on-0-rows -- a wrong/already-deleted taskId
  // returned {success:true} with no indication nothing matched, same bug
  // class as cart CRUD elsewhere in this project. .select().maybeSingle()
  // turns "0 rows matched" into an honest 404 instead.
  async deleteCareTask(payload: { token: string; taskId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('facility')
      .from('care_tasks')
      .delete()
      .eq('task_id', payload.taskId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Care task not found.',
      });
    return { success: true };
  }

  async listCareCompletions(payload: {
    token: string;
    from: string;
    to: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('facility')
      .from('care_completions')
      .select('task_id, occurrence_date, completed_by, completed_at')
      .gte('occurrence_date', payload.from)
      .lte('occurrence_date', payload.to);
    if (error) throw new RpcException(error.message);

    const rows = data || [];
    const staffIds = [
      ...new Set(rows.map((r: any) => r.completed_by).filter(Boolean)),
    ];
    let staffMap = new Map<string, string>();
    if (staffIds.length > 0) {
      // Admin client, not the caller's own: core.users RLS only lets a
      // user read their own row, so a Front Desk client resolving a
      // Groomer's name here would silently get zero rows back (no error —
      // RLS filters, it doesn't reject) and always fall through to the
      // generic label. Confirmed live: the same gap already exists in
      // booking.service.ts's assigned_staff_name ("Unknown Staff"),
      // flagged separately rather than fixed here.
      const adminClient = SupabaseFactory.createAdminClient();
      const { data: staff, error: staffError } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, name')
        .in('user_id', staffIds);
      if (staffError) throw new RpcException(staffError.message);
      staffMap = new Map((staff || []).map((s: any) => [s.user_id, s.name]));
    }

    return {
      success: true,
      data: rows.map((r: any) => ({
        task_id: r.task_id,
        date: r.occurrence_date,
        by: staffMap.get(r.completed_by) || 'Staff Member',
        at: r.completed_at,
      })),
    };
  }

  async setCareCompletion(payload: {
    token: string;
    completion: { task_id: string; date: string; done: boolean };
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const { task_id, date, done } = payload.completion;

    if (!done) {
      const { error } = await client
        .schema('facility')
        .from('care_completions')
        .delete()
        .eq('task_id', task_id)
        .eq('occurrence_date', date);
      if (error) throw new RpcException(error.message);
      return { success: true, data: null };
    }

    const { data, error } = await client
      .schema('facility')
      .from('care_completions')
      .upsert(
        {
          task_id,
          occurrence_date: date,
          completed_by: authUser.id,
          completed_at: new Date().toISOString(),
        },
        { onConflict: 'task_id,occurrence_date' },
      )
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    const { data: staff } = await client
      .schema('core')
      .from('users')
      .select('name')
      .eq('user_id', authUser.id)
      .maybeSingle();
    return {
      success: true,
      data: {
        task_id: data.task_id,
        date: data.occurrence_date,
        by: staff?.name || 'Staff Member',
        at: data.completed_at,
      },
    };
  }

  // =====================================
  // ROUTINE STEP COMPLETIONS
  // Replaces ScheduleView.jsx's local-only doneMap (pure React state, no
  // API call, lost on reload). Keyed by (booking_id, step_key) -- step_key
  // is a content-derived string the FE computes (not array position), so
  // a future change to a booking's routine composition can't silently
  // point an old completion at the wrong step.
  // =====================================
  async listRoutineCompletions(payload: {
    token: string;
    bookingIds: string[];
    // GAP FIX: optional -- only the gateway's GET /facility/routine-completions
    // supplies this (fetched from booking-service first, see
    // getBookingFieldsForRoutine/facility.controller.ts). Any other/older
    // caller still works exactly as before, just without the notification
    // side effect below.
    bookingMeta?: Array<{
      booking_id: string;
      service_type: string;
      type_option: string | null;
      add_on_keys: string[];
      appointment_time: string;
      booking_date: string;
      assigned_staff_id: string | null;
    }>;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('qr_tracking')
      .from('routine_completions')
      .select('booking_id, step_key, completed_by, completed_at')
      .in('booking_id', payload.bookingIds);
    if (error) throw new RpcException(error.message);

    const rows = data || [];
    const staffIds = [
      ...new Set(rows.map((r: any) => r.completed_by).filter(Boolean)),
    ];
    let staffMap = new Map<string, string>();
    if (staffIds.length > 0) {
      const adminClient = SupabaseFactory.createAdminClient();
      const { data: staff, error: staffError } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, name')
        .in('user_id', staffIds);
      if (staffError) throw new RpcException(staffError.message);
      staffMap = new Map((staff || []).map((s: any) => [s.user_id, s.name]));
    }

    // GAP FIX: tiered photo-task nudge/escalation. Lazy-checked here, same
    // pattern as the booking payment-deadline expiry checks -- fires
    // exactly when staff are actively viewing their schedule (ScheduleView.jsx
    // polls this endpoint every 30s, no websockets/cron in this project),
    // not on a background sweep.
    if (payload.bookingMeta && payload.bookingMeta.length > 0) {
      await this.checkPhotoTaskDeadlines(client, payload.bookingMeta);
    }

    return {
      success: true,
      data: rows.map((r: any) => ({
        booking_id: r.booking_id,
        step_key: r.step_key,
        by: staffMap.get(r.completed_by) || 'Staff Member',
        at: r.completed_at,
      })),
    };
  }

  // GAP FIX companion: 10 minutes before the booking's one 'update' step's
  // own scheduled clock time (computed the exact same way
  // buildRoutineSteps/getRoutineTaxonomy already do -- real per-service-type
  // offsets from appointment_time, not a flat timer since check-in) ->
  // nudge the assigned staff's own specialization audience. 10 minutes
  // after, if still no real Live Update -> also escalate to front desk.
  // Excludes bookings never checked in -- same reasoning as
  // getPhotoTaskCompliance above: no routine is actually in progress yet,
  // so there's nothing to be late on. No new table for dedup: each tier
  // gets a deterministic title embedding the booking_id, checked for an
  // existing match before inserting (see ensureNotificationOnce below).
  private async checkPhotoTaskDeadlines(
    client: any,
    bookingMeta: Array<{
      booking_id: string;
      service_type: string;
      type_option: string | null;
      add_on_keys: string[];
      appointment_time: string;
      booking_date: string;
      assigned_staff_id: string | null;
    }>,
  ): Promise<void> {
    const bookingIds = bookingMeta.map((b) => b.booking_id);

    const [
      { data: updates, error: updatesError },
      { data: requests, error: requestsError },
    ] = await Promise.all([
      client
        .schema('qr_tracking')
        .from('live_updates')
        .select('booking_id')
        .in('booking_id', bookingIds),
      client
        .schema('qr_tracking')
        .from('service_requests')
        .select('booking_id, check_in_timestamp')
        .in('booking_id', bookingIds),
    ]);
    if (updatesError) throw new RpcException(updatesError.message);
    if (requestsError) throw new RpcException(requestsError.message);

    const doneBookingIds = new Set(
      (updates || []).map((u: any) => u.booking_id),
    );
    const checkedInBookingIds = new Set(
      (requests || [])
        .filter((r: any) => r.check_in_timestamp)
        .map((r: any) => r.booking_id),
    );

    const now = Date.now();
    const tenMin = 10 * 60 * 1000;
    const adminClient = SupabaseFactory.createAdminClient();

    for (const meta of bookingMeta) {
      if (
        !doneBookingIds.has(meta.booking_id) &&
        checkedInBookingIds.has(meta.booking_id)
      ) {
        // Intentionally sequential, not parallelized -- see this helper's own comment.
        await this.checkPhotoTaskDeadlineFor(adminClient, meta, now, tenMin);
      }
    }
  }

  // Extracted from checkPhotoTaskDeadlines' loop body (SonarQube S3776,
  // Cognitive Complexity) -- same checks, same order, same notifications.
  // Still awaited one booking at a time from that loop (not parallelized):
  // this only ever covers the handful of bookings on the live schedule
  // calling GET /facility/routine-completions right now, so the sequential
  // cost is negligible, and ensureNotificationOnce's own
  // select-then-insert dedup check would otherwise race under concurrent
  // calls for the same audience+title.
  private async checkPhotoTaskDeadlineFor(
    adminClient: any,
    meta: {
      booking_id: string;
      service_type: string;
      type_option: string | null;
      add_on_keys: string[];
      appointment_time: string;
      booking_date: string;
      assigned_staff_id: string | null;
    },
    now: number,
    tenMin: number,
  ): Promise<void> {
    if (!meta.assigned_staff_id) return;

    const match = /^(\d{1,2}):(\d{2})/.exec(
      String(meta.appointment_time || ''),
    );
    const startMinutes = match ? Number(match[1]) * 60 + Number(match[2]) : 0;
    const steps = QrTrackingService.buildRoutineSteps(
      meta.service_type,
      startMinutes,
      null,
      meta.type_option,
      meta.add_on_keys,
    );
    const updateStep: any = steps.find((s: any) => s.category === 'update');
    if (!updateStep) return;

    // Manila (UTC+8) midnight of booking_date -- same business-timezone
    // convention as booking.service.ts's getMyBookings "todayManila" calc.
    const manilaMidnight = new Date(
      `${meta.booking_date}T00:00:00+08:00`,
    ).getTime();
    const scheduledTime = manilaMidnight + updateStep.start * 60 * 1000;

    let tier: 'near' | 'late' | null = null;
    if (now >= scheduledTime + tenMin) tier = 'late';
    else if (now >= scheduledTime - tenMin) tier = 'near';
    if (!tier) return;

    const { data: staff } = await adminClient
      .schema('core')
      .from('users')
      .select('specialization')
      .eq('user_id', meta.assigned_staff_id)
      .maybeSingle();
    const staffAudience =
      staff?.specialization === 'groomer' ? 'pet_groomer' : 'pet_attendant';
    const dueClock = QrTrackingService.formatRoutineClock(updateStep.start);

    await this.ensureNotificationOnce(
      adminClient,
      staffAudience,
      `Photo update due soon — booking ${meta.booking_id}`,
      `Send the owner a Live Update photo soon — it's due around ${dueClock}.`,
    );
    if (tier === 'late') {
      const lateTitle = `Photo update overdue — booking ${meta.booking_id}`;
      await this.ensureNotificationOnce(
        adminClient,
        staffAudience,
        lateTitle,
        `This booking's photo update is overdue (was due around ${dueClock}) and still hasn't been sent.`,
      );
      await this.ensureNotificationOnce(
        adminClient,
        'frontdesk',
        lateTitle,
        `A staff member's photo update for this booking is overdue — was due around ${dueClock}.`,
      );
    }
  }

  private async ensureNotificationOnce(
    adminClient: any,
    audience: string,
    title: string,
    body: string,
    link?: string | null,
  ): Promise<void> {
    const { data: existing, error: existingError } = await adminClient
      .schema('system')
      .from('notifications')
      .select('notification_id')
      .eq('audience', audience)
      .eq('title', title)
      .maybeSingle();
    if (existingError) throw new RpcException(existingError.message);
    if (existing) return;

    await this.createNotification({
      audience,
      title,
      body,
      link: link ?? null,
    });
  }

  async setRoutineCompletion(payload: {
    token: string;
    completion: { booking_id: string; step_key: string; done: boolean };
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const { booking_id, step_key, done } = payload.completion;

    if (!done) {
      const { error } = await client
        .schema('qr_tracking')
        .from('routine_completions')
        .delete()
        .eq('booking_id', booking_id)
        .eq('step_key', step_key);
      if (error) throw new RpcException(error.message);
      return { success: true, data: null };
    }

    // GAP FIX: marking an 'update'-category step done used to be a plain
    // checkbox with zero connection to the actual Live Updates feature --
    // staff could check it off without ever sending the owner a real
    // photo, making any SLA/compliance metric built on top of it
    // meaningless (confirmed: ScheduleView.jsx's "Mark done" button is
    // identical for every category, no gating). step_key's own format
    // (`${category}-${n}`) is how the category is derived here -- no new
    // field needed. Deliberately a simple existence check (does any real
    // Live Update exist for this booking), not a strict per-step link --
    // every routine only ever generates one 'update' step per booking, so
    // there's nothing to game across steps within the same booking.
    if (step_key.startsWith('update-')) {
      const { count, error: liveUpdateCheckError } = await client
        .schema('qr_tracking')
        .from('live_updates')
        .select('update_id', { count: 'exact', head: true })
        .eq('booking_id', booking_id);
      if (liveUpdateCheckError)
        throw new RpcException(liveUpdateCheckError.message);
      if (!count) {
        throw new RpcException({
          statusCode: 400,
          message:
            'Send a Live Update photo for this booking before marking this step done.',
        });
      }
    }

    const { data, error } = await client
      .schema('qr_tracking')
      .from('routine_completions')
      .upsert(
        {
          booking_id,
          step_key,
          completed_by: authUser.id,
          completed_at: new Date().toISOString(),
        },
        { onConflict: 'booking_id,step_key' },
      )
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    const { data: staff } = await client
      .schema('core')
      .from('users')
      .select('name')
      .eq('user_id', authUser.id)
      .maybeSingle();
    return {
      success: true,
      data: {
        booking_id: data.booking_id,
        step_key: data.step_key,
        by: staff?.name || 'Staff Member',
        at: data.completed_at,
      },
    };
  }

  // =====================================
  // ROUTINE TAXONOMY (read-only "menu" of valid step_keys for a booking)
  // Server-side port of Capstone-Frontend's ScheduleView.jsx buildRoutine/
  // buildGroomingRoutine/buildDaycareRoutine/buildHotelRoutine/medsStep/
  // feedingNote -- the FE itself never needs this (it already computes the
  // identical step_key locally from data it already holds). This exists
  // for callers that AREN'T that file -- the Capstone-AI agent layer has no
  // way to run FE JavaScript and is explicitly barred by its own rules from
  // reimplementing FE business logic, so without this it could never learn
  // a valid step_key to send to set_routine_completion above.
  //
  // GAP FIX: size/type_option/training_type/hourly_duration/add_on_keys
  // used to be destructured out of the booking payload in
  // createPendingBooking, used once for pricing, then discarded -- no
  // booking's actual selections were recoverable after creation, so this
  // could only ever return the plain base timeline. Now that
  // booking.service.ts persists all 5 (migration
  // add_booking_variant_selection_columns), full-shave/group-play/reheat/
  // hourly variants are computed for real, same triggers
  // ScheduleView.jsx's own builders use -- type_option/add_on_keys are the
  // actual real-data equivalents of the FE's text-label regex checks
  // (fullCut/groupPlay/reheat/hourly), not an approximation of them.
  //
  // Add-on step titles use the raw catalog key (e.g. "nail_trim_file"), not
  // a prettified label -- no key->label mapping exists server-side (FE's
  // labels only ever lived in ServiceBookingPage.jsx's own form config),
  // and inventing label text here risked silently drifting from the FE's
  // real wording. Legible as-is; a label map can be added later if needed.
  //
  // pet?.disability is also FE-demo-only -- core.pets has no such column --
  // so the hotel intake note always reads the real/plain branch.
  // =====================================
  private static hasRoutineValue(v?: string | null): boolean {
    return !!v && !/^none/i.test(v.trim());
  }

  private static routineStep(
    start: number,
    duration: number,
    category: string,
    title: string,
    note = '',
  ) {
    return { start, duration, category, title, note };
  }

  private static routineFeedingNote(pet: any, base: string): string {
    const notes = [base];
    if (QrTrackingService.hasRoutineValue(pet?.dietary_restrictions))
      notes.push(`Diet: ${pet.dietary_restrictions}`);
    if (QrTrackingService.hasRoutineValue(pet?.allergies))
      notes.push(`Avoid: ${pet.allergies}`);
    return notes.filter(Boolean).join(' · ');
  }

  private static routineMedsStep(pet: any, start: number) {
    if (!QrTrackingService.hasRoutineValue(pet?.medications)) return null;
    const asNeeded = /as needed/i.test(pet.medications);
    return QrTrackingService.routineStep(
      start,
      10,
      'health',
      asNeeded ? 'Medication check' : 'Give medication',
      asNeeded
        ? `${pet.medications} — only if symptoms appear`
        : pet.medications,
    );
  }

  // fullCut = type_option === 'Full Grooming' is the real equivalent of
  // ScheduleView.jsx's `/full (shave|grooming)/i.test(booking.service)` --
  // type_option is the actual field that drives that distinction (see
  // booking-pricing.ts's GROOMING_TYPES), not an approximation of it.
  private static buildGroomingRoutine(
    startMinutes: number,
    pet: any,
    typeOption?: string | null,
    addOnKeys?: string[] | null,
  ) {
    const fullCut = typeOption === 'Full Grooming';
    const shampooNote = QrTrackingService.hasRoutineValue(pet?.allergies)
      ? `Use hypoallergenic shampoo — allergic to ${pet.allergies}`
      : 'Use regular coat shampoo & conditioner';
    const routine = [
      QrTrackingService.routineStep(
        0,
        10,
        'arrival',
        'Check-in & handover',
        'Verify QR tag and confirm owner instructions',
      ),
      QrTrackingService.routineStep(
        10,
        10,
        'health',
        'Pre-groom assessment',
        [
          'Check skin, coat, ears & matting',
          QrTrackingService.hasRoutineValue(pet?.triggers) &&
            `Trigger: ${pet.triggers}`,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      QrTrackingService.routineStep(
        20,
        10,
        'potty',
        'Potty break',
        'Short walk before bath',
      ),
      QrTrackingService.routineStep(
        30,
        25,
        'grooming',
        'Bath & shampoo',
        shampooNote,
      ),
      QrTrackingService.routineStep(
        55,
        20,
        'grooming',
        'Blow-dry & brush-out',
        'Low heat setting',
      ),
    ];
    let t = 75;
    if (fullCut) {
      routine.push(
        QrTrackingService.routineStep(
          t,
          30,
          'grooming',
          'Haircut / full shave',
          typeOption || '',
        ),
      );
      t += 30;
    }
    (addOnKeys || []).forEach((key) => {
      routine.push(
        QrTrackingService.routineStep(t, 10, 'grooming', key, 'Add-on service'),
      );
      t += 10;
    });
    routine.push(
      QrTrackingService.routineStep(
        t,
        10,
        'feeding',
        'Water & treat',
        QrTrackingService.routineFeedingNote(
          pet,
          'Fresh water, small reward treat',
        ),
      ),
      QrTrackingService.routineStep(
        t + 10,
        5,
        'update',
        'Send "after" photo to owner',
        'Upload finished look',
      ),
      QrTrackingService.routineStep(
        t + 15,
        15,
        'arrival',
        'Ready for pick-up',
        'Hand over to front desk',
      ),
    );
    return routine.map((s) => ({ ...s, start: startMinutes + s.start }));
  }

  // groupPlay = addOnKeys.includes('group_play') -- real equivalent of
  // ScheduleView.jsx's `booking.addOns.some(a => /group play/i.test(a))`.
  private static buildDaycareRoutine(
    startMinutes: number,
    pet: any,
    addOnKeys?: string[] | null,
  ) {
    const groupPlay = (addOnKeys || []).includes('group_play');
    const day = [
      QrTrackingService.routineStep(
        startMinutes,
        15,
        'arrival',
        'Arrival & check-in',
        'Scan QR tag, receive belongings',
      ),
      QrTrackingService.routineStep(
        startMinutes + 15,
        15,
        'health',
        'Morning health check',
        'Check energy, appetite, eyes & coat',
      ),
      QrTrackingService.routineStep(
        startMinutes + 30,
        15,
        'potty',
        'Potty break',
        'Outdoor potty area',
      ),
      QrTrackingService.routineStep(
        startMinutes + 45,
        45,
        'play',
        groupPlay ? 'Group play session' : 'Free play & enrichment',
        groupPlay ? 'Add-on: supervised group play' : 'Toys & puzzle feeders',
      ),
      QrTrackingService.routineMedsStep(pet, 11 * 60 + 30),
      QrTrackingService.routineStep(
        12 * 60,
        30,
        'feeding',
        'Lunch',
        QrTrackingService.routineFeedingNote(pet, 'Owner-provided food'),
      ),
      QrTrackingService.routineStep(
        12 * 60 + 30,
        15,
        'potty',
        'Potty break',
        '',
      ),
      QrTrackingService.routineStep(
        13 * 60,
        90,
        'rest',
        'Nap time',
        'Quiet room, lights dimmed',
      ),
      QrTrackingService.routineStep(
        14 * 60 + 30,
        30,
        'play',
        'Outdoor walk',
        QrTrackingService.hasRoutineValue(pet?.triggers)
          ? `Watch out: ${pet.triggers}`
          : 'Leashed walk',
      ),
      QrTrackingService.routineStep(
        15 * 60,
        15,
        'feeding',
        'Afternoon snack & water',
        QrTrackingService.routineFeedingNote(pet, ''),
      ),
      QrTrackingService.routineStep(
        15 * 60 + 30,
        15,
        'potty',
        'Potty break & wipe-down',
        '',
      ),
      QrTrackingService.routineStep(
        16 * 60,
        10,
        'update',
        'Photo update to owner',
        'Share highlights of the day',
      ),
      QrTrackingService.routineStep(
        17 * 60,
        15,
        'arrival',
        'Ready for pick-up',
        'Return belongings, give day report',
      ),
    ];
    return day
      .filter(Boolean)
      .filter((s: any) => s.start >= startMinutes)
      .sort((a: any, b: any) => a.start - b.start);
  }

  // hourly = typeOption === 'Hourly' / reheat = addOnKeys.includes
  // ('food_reheating') -- real equivalents of ScheduleView.jsx's
  // `/hourly/i.test(booking.service)` and `.some(a => /reheat/i.test(a))`.
  // Also catches training/vet bookings, same fallback
  // ScheduleView.jsx's own buildRoutine uses.
  private static buildHotelRoutine(
    startMinutes: number,
    pet: any,
    typeOption?: string | null,
    addOnKeys?: string[] | null,
  ) {
    const hourly = typeOption === 'Hourly';
    const reheat = (addOnKeys || []).includes('food_reheating');

    if (hourly) {
      return [
        QrTrackingService.routineStep(
          startMinutes,
          15,
          'arrival',
          'Check-in',
          'Scan QR tag, store owner-provided food',
        ),
        QrTrackingService.routineStep(
          startMinutes + 15,
          15,
          'potty',
          'Potty break',
          '',
        ),
        QrTrackingService.routineStep(
          startMinutes + 30,
          30,
          'feeding',
          'Breakfast',
          QrTrackingService.routineFeedingNote(
            pet,
            reheat
              ? 'Reheat refrigerated wet food (add-on)'
              : 'Owner-provided food',
          ),
        ),
        QrTrackingService.routineStep(
          startMinutes + 60,
          45,
          'play',
          'Playtime & enrichment',
          QrTrackingService.hasRoutineValue(pet?.triggers)
            ? `Watch out: ${pet.triggers}`
            : '',
        ),
        QrTrackingService.routineStep(
          startMinutes + 105,
          60,
          'rest',
          'Rest in suite',
          'Fresh water available',
        ),
        QrTrackingService.routineStep(
          startMinutes + 165,
          15,
          'potty',
          'Potty break',
          '',
        ),
        QrTrackingService.routineStep(
          startMinutes + 180,
          10,
          'update',
          'Photo update to owner',
          '',
        ),
        QrTrackingService.routineStep(
          startMinutes + 210,
          15,
          'arrival',
          'Check-out',
          'Hand over to front desk',
        ),
      ];
    }

    const day = [
      QrTrackingService.routineStep(
        startMinutes,
        20,
        'arrival',
        'Check-in & suite setup',
        'Scan QR tag, set up bed and bowls',
      ),
      QrTrackingService.routineStep(
        startMinutes + 20,
        15,
        'health',
        'Intake health check',
        'Check coat, eyes & energy',
      ),
      QrTrackingService.routineStep(
        startMinutes + 35,
        15,
        'potty',
        'Potty break',
        '',
      ),
      QrTrackingService.routineStep(
        14 * 60 + 30,
        30,
        'play',
        'Playtime & enrichment',
        'Toys and socialization',
      ),
      QrTrackingService.routineStep(
        15 * 60 + 30,
        30,
        'potty',
        'Suite sanitation',
        'UV & ozone sterilization cycle',
      ),
      QrTrackingService.routineStep(16 * 60, 60, 'rest', 'Afternoon rest', ''),
      QrTrackingService.routineStep(
        17 * 60,
        10,
        'update',
        'Photo update to owner',
        '',
      ),
      QrTrackingService.routineStep(
        18 * 60,
        30,
        'feeding',
        'Dinner',
        QrTrackingService.routineFeedingNote(
          pet,
          reheat
            ? 'Reheat refrigerated wet food (add-on)'
            : 'Owner-provided food',
        ),
      ),
      QrTrackingService.routineMedsStep(pet, 18 * 60 + 30),
      QrTrackingService.routineStep(
        19 * 60,
        30,
        'play',
        'Evening walk & potty',
        QrTrackingService.hasRoutineValue(pet?.triggers)
          ? `Watch out: ${pet.triggers}`
          : 'Leashed walk',
      ),
      QrTrackingService.routineStep(
        20 * 60,
        15,
        'potty',
        'Bedtime potty break',
        '',
      ),
      QrTrackingService.routineStep(
        21 * 60,
        600,
        'rest',
        'Lights out',
        'Night-shift attendant on duty',
      ),
    ];
    return day
      .filter(Boolean)
      .filter((s: any) => s.start >= startMinutes)
      .sort((a: any, b: any) => a.start - b.start);
  }

  // Same dispatch + stepKey derivation as ScheduleView.jsx's buildRoutine --
  // only 'grooming'/'daycare' get their own builder, everything else
  // (boarding, training, vet_consultations, essentials) falls through to
  // the hotel builder, matching the FE's own fallback exactly.
  private static buildRoutineSteps(
    serviceType: string,
    startMinutes: number,
    pet: any,
    typeOption?: string | null,
    addOnKeys?: string[] | null,
  ) {
    let raw;
    if (serviceType === 'grooming') {
      raw = QrTrackingService.buildGroomingRoutine(
        startMinutes,
        pet,
        typeOption,
        addOnKeys,
      );
    } else if (serviceType === 'daycare') {
      raw = QrTrackingService.buildDaycareRoutine(startMinutes, pet, addOnKeys);
    } else {
      raw = QrTrackingService.buildHotelRoutine(
        startMinutes,
        pet,
        typeOption,
        addOnKeys,
      );
    }
    const seen: Record<string, number> = {};
    return raw.map((s: any) => {
      seen[s.category] = (seen[s.category] || 0) + 1;
      return { ...s, step_key: `${s.category}-${seen[s.category]}` };
    });
  }

  private static formatRoutineClock(totalMinutes: number): string {
    const h24 = Math.floor(totalMinutes / 60) % 24;
    const m = ((totalMinutes % 60) + 60) % 60;
    return `${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  // Extracted from getRoutineTaxonomy (SonarQube S3776, Cognitive
  // Complexity) -- same 4 fields, same order, mutates `pet` in place exactly
  // as this did inline.
  private static decryptPetSensitiveFields(pet: any): void {
    if (pet.allergies) pet.allergies = EncryptionUtil.decrypt(pet.allergies);
    if (pet.medications)
      pet.medications = EncryptionUtil.decrypt(pet.medications);
    if (pet.dietary_restrictions)
      pet.dietary_restrictions = EncryptionUtil.decrypt(
        pet.dietary_restrictions,
      );
    if (pet.triggers) pet.triggers = EncryptionUtil.decrypt(pet.triggers);
  }

  async getRoutineTaxonomy(payload: {
    bookingId: string;
    serviceType: string;
    appointmentTime: string;
    petId: string | null;
    typeOption?: string | null;
    hourlyDuration?: number | null;
    addOnKeys?: string[] | null;
  }) {
    let pet: any = null;
    if (payload.petId) {
      const adminClient = SupabaseFactory.createAdminClient();
      const { data } = await adminClient
        .schema('core')
        .from('pets')
        .select('allergies, medications, dietary_restrictions, triggers')
        .eq('pet_id', payload.petId)
        .maybeSingle();
      if (data) {
        pet = data;
        QrTrackingService.decryptPetSensitiveFields(pet);
      }
    }

    const match = /^(\d{1,2}):(\d{2})/.exec(
      String(payload.appointmentTime || ''),
    );
    const startMinutes = match ? Number(match[1]) * 60 + Number(match[2]) : 0;

    const steps = QrTrackingService.buildRoutineSteps(
      payload.serviceType,
      startMinutes,
      pet,
      payload.typeOption,
      payload.addOnKeys,
    );

    return {
      success: true,
      data: {
        booking_id: payload.bookingId,
        service_type: payload.serviceType,
        type_option: payload.typeOption || null,
        add_on_keys: payload.addOnKeys || [],
        steps: steps.map((s: any) => ({
          step_key: s.step_key,
          category: s.category,
          title: s.title,
          note: s.note,
          scheduled_time: QrTrackingService.formatRoutineClock(s.start),
        })),
      },
    };
  }

  // =====================================
  // PET BELONGINGS (check-in)
  // Replaces Capstone-Frontend's utils/belongingsStore.js (same
  // localStorage-only pattern and header comment as facility care above).
  // One row per booking, upserted — matches saveBelongings always
  // overwriting rather than keeping history.
  // =====================================

  async getBelongings(payload: { token: string; bookingId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('qr_tracking')
      .from('pet_belongings')
      .select('*')
      .eq('booking_id', payload.bookingId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data) return { success: true, data: null };

    // Admin client — same reason as listCareCompletions above: an
    // Attendant/Groomer client resolving a Front Desk staff member's name
    // is a cross-user read, which core.users RLS silently filters to zero
    // rows rather than erroring.
    const adminClient = SupabaseFactory.createAdminClient();
    const { data: staff, error: staffError } = await adminClient
      .schema('core')
      .from('users')
      .select('name')
      .eq('user_id', data.recorded_by)
      .maybeSingle();
    if (staffError) throw new RpcException(staffError.message);

    return {
      success: true,
      data: {
        booking_id: data.booking_id,
        basket: data.basket,
        items: data.items || [],
        note: data.note,
        recorded_by: staff?.name || 'Front Desk',
        recorded_at: data.recorded_at,
      },
    };
  }

  // GAP FIX: N+1 pattern — Front Desk's Dashboard was calling
  // GET /facility/belongings/:booking_id once per in-progress booking
  // (140+ real calls in one real session, enough to exhaust the shared
  // rate limit on its own). One bulk call instead, same ownership/RLS as
  // getBelongings above — just .in() instead of .eq(), chunked at 150 per
  // request (same HeadersOverflowError-avoidance pattern already used for
  // order_items/products/users chunking elsewhere this session). Keyed by
  // booking_id in the response so the FE can do a direct map lookup
  // instead of re-filtering an array.
  async getBelongingsBulk(payload: { token: string; bookingIds: string[] }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const CHUNK_SIZE = 150;
    const chunks: string[][] = [];
    for (let i = 0; i < payload.bookingIds.length; i += CHUNK_SIZE)
      chunks.push(payload.bookingIds.slice(i, i + CHUNK_SIZE));

    const results = await Promise.all(
      chunks.map((chunk) =>
        client
          .schema('qr_tracking')
          .from('pet_belongings')
          .select('*')
          .in('booking_id', chunk),
      ),
    );
    const rows: any[] = [];
    for (const { data, error } of results) {
      if (error) throw new RpcException(error.message);
      rows.push(...(data || []));
    }
    if (rows.length === 0) return { success: true, data: {} };

    const adminClient = SupabaseFactory.createAdminClient();
    const staffIds = [
      ...new Set(rows.map((r: any) => r.recorded_by).filter(Boolean)),
    ];
    let staffMap = new Map<string, string>();
    if (staffIds.length > 0) {
      const { data: staff, error: staffError } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, name')
        .in('user_id', staffIds);
      if (staffError) throw new RpcException(staffError.message);
      staffMap = new Map((staff || []).map((s: any) => [s.user_id, s.name]));
    }

    const data: Record<string, any> = {};
    for (const r of rows) {
      data[r.booking_id] = {
        booking_id: r.booking_id,
        basket: r.basket,
        items: r.items || [],
        note: r.note,
        recorded_by: staffMap.get(r.recorded_by) || 'Front Desk',
        recorded_at: r.recorded_at,
      };
    }
    return { success: true, data };
  }

  async saveBelongings(payload: {
    token: string;
    bookingId: string;
    belongings: { basket?: string | null; items: string[]; note?: string };
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);

    const { data, error } = await client
      .schema('qr_tracking')
      .from('pet_belongings')
      .upsert(
        {
          booking_id: payload.bookingId,
          basket: payload.belongings.basket ?? null,
          items: payload.belongings.items || [],
          note: payload.belongings.note ?? null,
          recorded_by: authUser.id,
          recorded_at: new Date().toISOString(),
        },
        { onConflict: 'booking_id' },
      )
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    const { data: staff } = await client
      .schema('core')
      .from('users')
      .select('name')
      .eq('user_id', authUser.id)
      .maybeSingle();

    return {
      success: true,
      data: {
        booking_id: data.booking_id,
        basket: data.basket,
        items: data.items || [],
        note: data.note,
        recorded_by: staff?.name || 'Front Desk',
        recorded_at: data.recorded_at,
      },
    };
  }

  // =====================================
  // STAFF: ALL PETS (Manager Pet Profiles tab)
  // get_my_pets is hardcoded to the caller's own owner_id — see the
  // comment on this route in qr-tracking.controller.ts (gateway). This is
  // a separate, additive endpoint, not a change to that one. Admin client,
  // not user-scoped: this is inherently a cross-user read (staff reading
  // every pet owner's pets), and the name-resolution bug fixed elsewhere
  // this session confirmed user-scoped cross-user reads on core.users
  // silently return nothing rather than erroring — using admin here
  // avoids that trap for both the pets and the owner-name lookup.
  // =====================================
  async getAllPets(payload: {
    token: string;
    search?: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
    );

    let ownerIdsMatchingSearch: string[] = [];
    if (payload.search) {
      const { data: matchedOwners } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id')
        .ilike('name', `%${payload.search}%`);
      ownerIdsMatchingSearch = (matchedOwners || []).map((u: any) => u.user_id);
    }

    let query = adminClient
      .schema('core')
      .from('pets')
      .select('*', { count: 'exact' })
      .eq('is_active', true);
    if (payload.search) {
      const ownerClause =
        ownerIdsMatchingSearch.length > 0
          ? `,owner_id.in.(${ownerIdsMatchingSearch.join(',')})`
          : '';
      query = query.or(
        `name.ilike.%${payload.search}%,species.ilike.%${payload.search}%,breed.ilike.%${payload.search}%${ownerClause}`,
      );
    }

    const { data, error, count } = await rangeOrEmpty(
      query
        .order('created_at', { ascending: false })
        .order('pet_id', { ascending: true })
        .range(from, to),
    );
    if (error) throw new RpcException(error.message);

    const pets = data || [];
    const ownerIds = [
      ...new Set(pets.map((p: any) => p.owner_id).filter(Boolean)),
    ];
    let ownerMap = new Map<
      string,
      { name: string; contact_number: string | null }
    >();
    if (ownerIds.length > 0) {
      const { data: owners, error: ownersError } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, name, contact_number')
        .in('user_id', ownerIds);
      if (ownersError) throw new RpcException(ownersError.message);
      ownerMap = new Map(
        (owners || []).map((o: any) => [
          o.user_id,
          { name: o.name, contact_number: o.contact_number },
        ]),
      );
    }

    // Same AES-256 decryption as getMyPets above — these fields are
    // encrypted at rest regardless of who reads them.
    const enriched = pets.map((pet: any) => {
      if (pet.vaccination_status)
        pet.vaccination_status = EncryptionUtil.decrypt(pet.vaccination_status);
      if (pet.allergies) pet.allergies = EncryptionUtil.decrypt(pet.allergies);
      if (pet.medications)
        pet.medications = EncryptionUtil.decrypt(pet.medications);
      if (pet.dietary_restrictions)
        pet.dietary_restrictions = EncryptionUtil.decrypt(
          pet.dietary_restrictions,
        );
      if (pet.triggers) pet.triggers = EncryptionUtil.decrypt(pet.triggers);
      const owner = ownerMap.get(pet.owner_id);
      return {
        ...pet,
        owner_name: owner?.name || 'Unknown Owner',
        owner_contact_number: owner?.contact_number || null,
      };
    });

    return {
      success: true,
      ...buildPaginatedResponse(enriched, page, pageSize, count || 0),
    };
  }

  // =====================================
  // PROMOTIONS
  // Replaces Capstone-Frontend's hooks/usePromotions.js (localStorage
  // only). Field names match that hook exactly — see the migration's own
  // comment for why this isn't the broader title/description/date-range
  // shape first proposed.
  // =====================================

  private formatPromotion(row: any) {
    return {
      promotion_id: row.promotion_id,
      image: row.image,
      alt: row.alt,
      heading: row.heading,
      text: row.text,
      btnText: row.btn_text,
      services: row.services || [],
      requiresAuth: row.requires_auth,
      is_active: row.is_active,
      created_by: row.created_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
      approval_status: row.approval_status,
      review_reason: row.review_reason,
      decided_by: row.decided_by,
      decided_at: row.decided_at,
      submitted_at: row.submitted_at,
    };
  }

  // Admin client: LandingPage.jsx shows promotions to logged-out
  // visitors, so this has to work with no token at all, not just a
  // user-scoped one.
  // GAP FIX: archived promos were only ever hidden client-side (a
  // localStorage-only flag on whichever staff browser archived them) —
  // a real customer on a different device would still see one. Filtered
  // to is_active here now, server-side, so "archived" actually means
  // hidden from every visitor, not just the archiving staff member.
  async listPromotions() {
    const adminClient = SupabaseFactory.createAdminClient();
    // GAP FIX: a Manager's pending (unreviewed) or rejected edit was
    // showing on the public landing page immediately -- approval was
    // enforced nowhere, so it only ever looked enforced if nobody tested
    // a Manager save followed by an incognito/second-browser check.
    const { data, error } = await adminClient
      .schema('marketing')
      .from('promotions')
      .select('*')
      .eq('is_active', true)
      .eq('approval_status', 'approved')
      .order('created_at', { ascending: false });
    if (error) throw new RpcException(error.message);
    return {
      success: true,
      data: (data || []).map((row: any) => this.formatPromotion(row)),
    };
  }

  // Staff-only counterpart (gated in the controller) — includes archived
  // promotions too, so Manager/Business Owner can find one to restore.
  async listAllPromotions() {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('marketing')
      .from('promotions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new RpcException(error.message);
    return {
      success: true,
      data: (data || []).map((row: any) => this.formatPromotion(row)),
    };
  }

  // Manager saves always need Business Owner review before they go live
  // (matches Capstone-Frontend's ManagerPromotionsPage.jsx confirm-dialog
  // copy: "It will show on the landing page once the Business Owner
  // approves it" -- shown unconditionally on every save, not opt-in).
  // A Business Owner save has no one else to review it, so it's live
  // immediately -- self-review would just be a pointless extra click.
  async createPromotion(payload: {
    token: string;
    promotion: any;
    callerRoleId: number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const now = new Date().toISOString();
    const isOwner = payload.callerRoleId === 1;

    const { data, error } = await client
      .schema('marketing')
      .from('promotions')
      .insert({
        image: payload.promotion.image ?? null,
        alt: payload.promotion.alt ?? null,
        heading: payload.promotion.heading,
        text: payload.promotion.text ?? null,
        btn_text: payload.promotion.btnText ?? 'Learn More',
        services: payload.promotion.services ?? [],
        requires_auth: payload.promotion.requiresAuth ?? false,
        created_by: authUser.id,
        approval_status: isOwner ? 'approved' : 'pending',
        submitted_at: isOwner ? null : now,
        decided_by: isOwner ? authUser.id : null,
        decided_at: isOwner ? now : null,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data: this.formatPromotion(data) };
  }

  async updatePromotion(payload: {
    token: string;
    promotionId: string;
    promotion: any;
    callerRoleId: number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const now = new Date().toISOString();
    const isOwner = payload.callerRoleId === 1;

    const { data, error } = await client
      .schema('marketing')
      .from('promotions')
      .update({
        image: payload.promotion.image ?? null,
        alt: payload.promotion.alt ?? null,
        heading: payload.promotion.heading,
        text: payload.promotion.text ?? null,
        btn_text: payload.promotion.btnText ?? 'Learn More',
        services: payload.promotion.services ?? [],
        requires_auth: payload.promotion.requiresAuth ?? false,
        updated_at: now,
        // An edit re-opens approval -- an already-approved promo a
        // Manager then edits should not stay live unreviewed.
        approval_status: isOwner ? 'approved' : 'pending',
        review_reason: null,
        submitted_at: isOwner ? null : now,
        decided_by: isOwner ? authUser.id : null,
        decided_at: isOwner ? now : null,
      })
      .eq('promotion_id', payload.promotionId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Promotion not found.',
      });
    return { success: true, data: this.formatPromotion(data) };
  }

  // Business Owner-only (gated in the gateway controller). decision:
  // 'approved' | 'rejected'; reason is stored only when rejecting, same
  // convention as discount review (reviewDiscount).
  async reviewPromotion(payload: {
    token: string;
    promotionId: string;
    decision: 'approved' | 'rejected';
    reason?: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);

    const { data, error } = await client
      .schema('marketing')
      .from('promotions')
      .update({
        approval_status: payload.decision,
        review_reason:
          payload.decision === 'rejected' ? (payload.reason ?? null) : null,
        decided_by: authUser.id,
        decided_at: new Date().toISOString(),
      })
      .eq('promotion_id', payload.promotionId)
      .eq('approval_status', 'pending')
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Promotion not found, or not pending review.',
      });
    return { success: true, data: this.formatPromotion(data) };
  }

  // GAP FIX: silent-success-on-0-rows (same bug class as deleteCareTask above).
  async deletePromotion(payload: { token: string; promotionId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('marketing')
      .from('promotions')
      .delete()
      .eq('promotion_id', payload.promotionId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Promotion not found.',
      });
    return { success: true };
  }

  // Same no-body shape as auth.service.ts's setAccountActive — a promo
  // archive/restore is lower-stakes than inventory's deactivate (no
  // password re-confirm needed here).
  private async setPromotionActive(
    payload: { token: string; promotionId: string },
    active: boolean,
  ) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('marketing')
      .from('promotions')
      .update({ is_active: active, updated_at: new Date().toISOString() })
      .eq('promotion_id', payload.promotionId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Promotion not found.',
      });
    return {
      success: true,
      message: active ? 'Promotion restored.' : 'Promotion archived.',
      data: this.formatPromotion(data),
    };
  }

  archivePromotion(payload: { token: string; promotionId: string }) {
    return this.setPromotionActive(payload, false);
  }

  restorePromotion(payload: { token: string; promotionId: string }) {
    return this.setPromotionActive(payload, true);
  }

  // =====================================
  // AUDIT LOG
  // Moved here from the gateway (apps/api/src/audit-log.service.ts) for
  // consistency: every other new, ownerless feature this session
  // (Facility Care, Promotions, staff pets listing) lives in this
  // microservice, not the gateway. Reads system.action_log, written by
  // ActionLogInterceptor, which stays in the gateway process (it has to —
  // it reads request.user off the live request) — only the read moves.
  // Admin client, unchanged from the original: no RLS story exists for
  // system.action_log, authorization is enforced entirely by the
  // gateway's @Roles(1, 5) on this route, same as before the move.
  // =====================================
  async listAuditLog(payload: {
    page?: string | number;
    pageSize?: string | number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
    );

    const { data, error, count } = await rangeOrEmpty(
      adminClient
        .schema('system')
        .from('action_log')
        .select(
          'log_id, user_id, endpoint, method, status_code, success, source, created_at',
          { count: 'exact' },
        )
        .order('created_at', { ascending: false })
        .order('log_id', { ascending: true }) // unique tiebreaker: same-timestamp entries tie across pages
        .range(from, to),
    );
    if (error) throw new RpcException(error.message);

    const rows = data || [];
    const userIds = [
      ...new Set(rows.map((r: any) => r.user_id).filter(Boolean)),
    ];
    let userMap = new Map<string, string>();
    if (userIds.length > 0) {
      const { data: users, error: usersError } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, name')
        .in('user_id', userIds);
      if (usersError) throw new RpcException(usersError.message);
      userMap = new Map((users || []).map((u: any) => [u.user_id, u.name]));
    }

    const formatted = rows.map((r: any) => ({
      id: r.log_id,
      actor: r.user_id ? userMap.get(r.user_id) || 'Unknown User' : 'Guest',
      endpoint: r.endpoint,
      method: r.method,
      status_code: r.status_code,
      success: r.success,
      source: r.source,
      timestamp: r.created_at,
    }));

    return {
      success: true,
      ...buildPaginatedResponse(formatted, page, pageSize, count || 0),
    };
  }

  // =====================================
  // NOTIFICATIONS
  // Gateway-owned concept (triggered from every other service), but the
  // actual CRUD lives here, same reasoning as Audit Log/Promotions/
  // Facility Care above — no microservice-to-microservice calls, the
  // gateway makes a second TCP call here right after each relevant
  // action's primary call succeeds.
  // =====================================

  // audience: 'frontdesk' | 'pet_attendant' | 'pet_groomer' | 'owner:<user_id>'
  async createNotification(payload: {
    audience: string;
    title: string;
    body: string;
    link?: string | null;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('system')
      .from('notifications')
      .insert({
        audience: payload.audience,
        title: payload.title,
        body: payload.body,
        link: payload.link || null,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  // Resolves the caller's own audiences server-side from their real
  // role/id — never trusts a client-sent audience string. A Pet Owner
  // only ever gets their own 'owner:<user_id>' notifications; staff get
  // their role's shared audience (Attendant/Groomer split by
  // specialization, same mapping as every other staff-audience concept
  // in this codebase).
  // req.user at the gateway only ever carries {user_id, role_id,
  // access_token} — the gateway never touches the DB directly (same rule
  // Audit Log's move here was for), so specialization is resolved right
  // here, not expected from the caller.
  private async resolveAudiences(
    adminClient: any,
    callerId: string,
    roleId: number,
  ): Promise<string[]> {
    if (roleId === 4) return [`owner:${callerId}`];
    if (roleId === 2) return ['frontdesk'];
    if (roleId === 3) {
      const { data: staff } = await adminClient
        .schema('core')
        .from('users')
        .select('specialization')
        .eq('user_id', callerId)
        .maybeSingle();
      return [
        staff?.specialization === 'groomer' ? 'pet_groomer' : 'pet_attendant',
      ];
    }
    // GAP FIX: Manager/Business Owner used to have no personal audience at
    // all (discount-request-created, restock-requested, etc. had nowhere
    // to land for them) -- separate audiences, not a shared one, matching
    // every other role split in this codebase (@Roles(1, 5) is always two
    // distinct numbers, never merged).
    if (roleId === 1) return ['bussowner'];
    if (roleId === 5) return ['manager'];
    return [];
  }

  async listNotifications(payload: {
    callerId: string;
    roleId: number;
    unreadOnly?: boolean;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const audiences = await this.resolveAudiences(
      adminClient,
      payload.callerId,
      payload.roleId,
    );
    if (audiences.length === 0) return { success: true, data: [] };

    let query = adminClient
      .schema('system')
      .from('notifications')
      .select('*')
      .in('audience', audiences);
    if (payload.unreadOnly) query = query.eq('read', false);
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw new RpcException(error.message);

    return { success: true, data: data || [] };
  }

  // Shared per-audience, same as the FE's existing local semantics — one
  // staff member marking it read clears it for the whole role.
  async markNotificationsRead(payload: {
    callerId: string;
    roleId: number;
    notificationIds?: string[];
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const audiences = await this.resolveAudiences(
      adminClient,
      payload.callerId,
      payload.roleId,
    );
    if (audiences.length === 0) return { success: true };

    let query = adminClient
      .schema('system')
      .from('notifications')
      .update({ read: true })
      .in('audience', audiences);
    if (payload.notificationIds?.length)
      query = query.in('notification_id', payload.notificationIds);
    const { error } = await query;
    if (error) throw new RpcException(error.message);

    return { success: true };
  }

  // =====================================
  // SOP CHECKLIST COMPLETIONS
  // Checklist items themselves are hardcoded per role in the FE
  // (SOP_ITEMS) — only completions are persisted here. One row per
  // (item_id, date); re-marking an already-completed item is a no-op
  // (upsert), un-marking just deletes the row.
  // =====================================

  async markSopComplete(payload: {
    completedBy: string;
    itemId: string;
    date?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const completionDate =
      payload.date || new Date().toISOString().slice(0, 10);

    const { data: existing } = await adminClient
      .schema('qr_tracking')
      .from('sop_completions')
      .select('completion_id')
      .eq('item_id', payload.itemId)
      .eq('completion_date', completionDate)
      .maybeSingle();
    if (existing) return { success: true, message: 'Already marked complete.' };

    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('sop_completions')
      .insert({
        item_id: payload.itemId,
        completion_date: completionDate,
        completed_by: payload.completedBy,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);

    return { success: true, data, message: 'Marked complete.' };
  }

  async unmarkSopComplete(payload: { itemId: string; date?: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const completionDate =
      payload.date || new Date().toISOString().slice(0, 10);

    const { error } = await adminClient
      .schema('qr_tracking')
      .from('sop_completions')
      .delete()
      .eq('item_id', payload.itemId)
      .eq('completion_date', completionDate);
    if (error) throw new RpcException(error.message);

    return { success: true, message: 'Unmarked.' };
  }

  async listSopCompletions(payload: { date?: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const completionDate =
      payload.date || new Date().toISOString().slice(0, 10);

    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('sop_completions')
      .select('*')
      .eq('completion_date', completionDate);
    if (error) throw new RpcException(error.message);

    return { success: true, data: data || [] };
  }

  // GAP FIX: the checklist's own content (which items exist, their shift
  // and text) used to be a hardcoded FE constant (SOP_ITEMS) with no
  // backend resource at all -- Manager had no way to add, edit, or remove
  // a task without a code change + redeploy. Admin-client-only, zero RLS
  // (same posture as sop_completions above), authorization via the
  // gateway's @Roles() guard only.
  async listSopItems(payload: { role?: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    let query = adminClient
      .schema('qr_tracking')
      .from('sop_items')
      .select('*')
      .eq('is_active', true)
      .order('role', { ascending: true })
      .order('sort_order', { ascending: true });
    if (payload.role) query = query.eq('role', payload.role);

    const { data, error } = await query;
    if (error) throw new RpcException(error.message);

    return { success: true, data: data || [] };
  }

  async createSopItem(payload: {
    role: string;
    shift: string;
    text: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();

    // Highest existing sort_order for this role + 1, so a new item lands
    // at the end of its shift group rather than needing a manual number.
    const { data: existing, error: existingError } = await adminClient
      .schema('qr_tracking')
      .from('sop_items')
      .select('sort_order')
      .eq('role', payload.role)
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existingError) throw new RpcException(existingError.message);

    const itemId = `${payload.role}-${Date.now()}`;
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('sop_items')
      .insert({
        item_id: itemId,
        role: payload.role,
        shift: payload.shift,
        text: payload.text,
        sort_order: (existing?.sort_order || 0) + 1,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);

    return { success: true, data, message: 'Task added.' };
  }

  async updateSopItem(payload: {
    itemId: string;
    shift?: string;
    text?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (payload.shift) update.shift = payload.shift;
    if (payload.text) update.text = payload.text;

    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('sop_items')
      .update(update)
      .eq('item_id', payload.itemId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({ statusCode: 404, message: 'Task not found.' });

    return { success: true, data, message: 'Task updated.' };
  }

  // Soft-delete (is_active = false), not a hard DELETE -- same pattern as
  // inventory items/pets elsewhere in this codebase. A hard delete would
  // leave every historical sop_completions row referencing this item_id
  // (no FK to cascade or block it) pointing at nothing, silently losing
  // the task's own text/shift from past compliance history.
  async deactivateSopItem(payload: { itemId: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('sop_items')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('item_id', payload.itemId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({ statusCode: 404, message: 'Task not found.' });

    return { success: true, message: 'Task removed.' };
  }

  // =====================================
  // CLIENT INQUIRIES
  // GAP FIX: PawBot's "a staff member will assist you soon" escalation used
  // to be 100% local (inquiryStore.js) -- invisible across devices/staff,
  // and Generate Reports' "Inquiries answered %" had no real data to
  // compute from at all. Admin-client-only, zero RLS, same posture as
  // sop_items/sop_completions above. owner_id nullable: PawBot also serves
  // guests with no account yet, matching the local version's name/email
  // fallback.
  // =====================================
  async createInquiry(payload: {
    owner_id?: string;
    name: string;
    email?: string;
    text: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('inquiries')
      .insert({
        owner_id: payload.owner_id || null,
        name: payload.name,
        email: payload.email || null,
        text: payload.text,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);

    return { success: true, data, message: 'Inquiry submitted.' };
  }

  // Staff-only (gated at the gateway) -- newest first, matching the local
  // version's own stated order.
  async listInquiries(payload: { status?: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    let query = adminClient
      .schema('qr_tracking')
      .from('inquiries')
      .select('*')
      .order('created_at', { ascending: false });
    if (payload.status) query = query.eq('status', payload.status);

    const { data, error } = await query;
    if (error) throw new RpcException(error.message);

    return { success: true, data: data || [] };
  }

  async answerInquiry(payload: {
    inquiryId: string;
    reply: string;
    answeredBy: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('inquiries')
      .update({
        status: 'answered',
        reply: payload.reply,
        answered_by: payload.answeredBy,
        answered_at: new Date().toISOString(),
        client_notified: false,
      })
      .eq('inquiry_id', payload.inquiryId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({ statusCode: 404, message: 'Inquiry not found.' });

    return { success: true, data, message: 'Reply sent.' };
  }

  // GAP FIX: Generate Reports used to compute average rating from
  // getLocalFeedbacks()+defaultFeedbacks -- 100% browser-local/demo data,
  // not the real qr_tracking.feedback table this exact app already writes
  // real reviews to (same table the public Landing Page's testimonials
  // already pull real data from). SOP compliance now uses the real,
  // currently-active sop_items count per role instead of the hardcoded
  // SOP_ITEMS constant -- after today's SOP CRUD feature, that constant no
  // longer reflects the real task list a Manager may have edited.
  // Inquiries now reads the real backend table built earlier in this same
  // pass, replacing 100% local inquiryStore.js data.
  async getReportsOperationsSummary(payload: { from: string; to: string }) {
    const adminClient = SupabaseFactory.createAdminClient();

    // GAP FIX: a plain .select() with no .range() silently caps results at
    // PostgREST's own default row limit -- confirmed live elsewhere in this
    // same reports feature (bookings table returned exactly 5000 of a real
    // 7,265+ rows). feedback is small today but grows unboundedly over the
    // app's lifetime, so page through it rather than assume it stays small.
    const feedbackRows: any[] = [];
    {
      const pageSize = 1000;
      let page = 0;
      for (;;) {
        const { data, error } = await rangeOrEmpty(
          adminClient
            .schema('qr_tracking')
            .from('feedback')
            .select('rating')
            .range(page * pageSize, page * pageSize + pageSize - 1),
        );
        if (error) throw new RpcException(error.message);
        feedbackRows.push(...(data || []));
        if (!data || data.length < pageSize) break;
        page += 1;
      }
    }
    const avgRating =
      feedbackRows && feedbackRows.length
        ? feedbackRows.reduce((s: number, r: any) => s + Number(r.rating || 0), 0) /
          feedbackRows.length
        : 0;

    // SOP compliance: always "last 7 real days", independent of the
    // report's own date-range picker -- same fixed window SopCompliancePage
    // and the original client-side calc both already used.
    const today = new Date();
    const sevenDaysAgo = new Date(today);
    sevenDaysAgo.setDate(today.getDate() - 6);
    const sevenDaysAgoStr = sevenDaysAgo.toISOString().slice(0, 10);
    const todayStr = today.toISOString().slice(0, 10);

    const { data: activeItems, error: itemsError } = await adminClient
      .schema('qr_tracking')
      .from('sop_items')
      .select('item_id, role')
      .eq('is_active', true);
    if (itemsError) throw new RpcException(itemsError.message);

    const { data: completions, error: completionsError } = await adminClient
      .schema('qr_tracking')
      .from('sop_completions')
      .select('item_id, completion_date')
      .gte('completion_date', sevenDaysAgoStr)
      .lte('completion_date', todayStr);
    if (completionsError) throw new RpcException(completionsError.message);

    const itemsByRole = new Map<string, Set<string>>();
    for (const item of activeItems || []) {
      if (!itemsByRole.has(item.role)) itemsByRole.set(item.role, new Set());
      itemsByRole.get(item.role)!.add(item.item_id);
    }
    const itemIdToRole = new Map(
      (activeItems || []).map((i: any) => [i.item_id, i.role]),
    );
    // Unique (item_id, date) completions, same as the original "done this
    // many of the 7-day grid cells" counting, not raw completion rows
    // (re-marking an already-completed item is a no-op server-side, but
    // this guards the count either way).
    const doneByRole = new Map<string, number>();
    const seenCells = new Set<string>();
    for (const c of completions || []) {
      const role = itemIdToRole.get(c.item_id);
      if (!role) continue;
      const cellKey = `${c.item_id}|${c.completion_date}`;
      if (seenCells.has(cellKey)) continue;
      seenCells.add(cellKey);
      doneByRole.set(role, (doneByRole.get(role) || 0) + 1);
    }
    const sopComplianceByRole: Record<string, number> = {};
    for (const [role, ids] of itemsByRole.entries()) {
      const possible = ids.size * 7;
      sopComplianceByRole[role] = possible
        ? Math.round(((doneByRole.get(role) || 0) / possible) * 100)
        : 0;
    }

    const { data: periodInquiries, error: inquiriesError } = await adminClient
      .schema('qr_tracking')
      .from('inquiries')
      .select('status, created_at')
      .gte('created_at', `${payload.from}T00:00:00.000Z`)
      .lte('created_at', `${payload.to}T23:59:59.999Z`);
    if (inquiriesError) throw new RpcException(inquiriesError.message);
    const inquiriesTotal = (periodInquiries || []).length;
    const inquiriesAnswered = (periodInquiries || []).filter(
      (i: any) => i.status === 'answered',
    ).length;
    const answeredRate = inquiriesTotal
      ? Math.round((inquiriesAnswered / inquiriesTotal) * 100)
      : 100;

    return {
      success: true,
      avg_rating: Math.round(avgRating * 10) / 10,
      feedback_count: (feedbackRows || []).length,
      sop_compliance_by_role: sopComplianceByRole,
      inquiries_total: inquiriesTotal,
      inquiries_answered_rate: answeredRate,
    };
  }

  async markInquiriesNotified(payload: { inquiryIds: string[] }) {
    if (!payload.inquiryIds?.length) return { success: true };
    const adminClient = SupabaseFactory.createAdminClient();
    const { error } = await adminClient
      .schema('qr_tracking')
      .from('inquiries')
      .update({ client_notified: true })
      .in('inquiry_id', payload.inquiryIds);
    if (error) throw new RpcException(error.message);

    return { success: true };
  }

  // =====================================
  // MARKETING CALENDAR
  // Same domain/schema as Promotions (marketing.*) — a content-planning
  // calendar rather than live storefront promos. Manager full CRUD,
  // Business Owner read-only (gated in the controller, matching the FE's
  // own canEdit={!isOwner} split exactly).
  // =====================================

  async listMarketingCalendar() {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('marketing')
      .from('content_calendar')
      .select('*')
      .order('entry_date', { ascending: true });
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || [] };
  }

  async createMarketingEntry(payload: {
    createdBy: string;
    date: string;
    title: string;
    platform: string;
    type: string;
    status?: string;
    notes?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('marketing')
      .from('content_calendar')
      .insert({
        entry_date: payload.date,
        title: payload.title,
        platform: payload.platform,
        type: payload.type,
        status: payload.status || 'Idea',
        notes: payload.notes || null,
        created_by: payload.createdBy,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async updateMarketingEntry(payload: {
    entryId: string;
    date?: string;
    title?: string;
    platform?: string;
    type?: string;
    status?: string;
    notes?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const updateData: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };
    if (payload.date !== undefined) updateData.entry_date = payload.date;
    if (payload.title !== undefined) updateData.title = payload.title;
    if (payload.platform !== undefined) updateData.platform = payload.platform;
    if (payload.type !== undefined) updateData.type = payload.type;
    if (payload.status !== undefined) updateData.status = payload.status;
    if (payload.notes !== undefined) updateData.notes = payload.notes;

    const { data, error } = await adminClient
      .schema('marketing')
      .from('content_calendar')
      .update(updateData)
      .eq('entry_id', payload.entryId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Calendar entry not found.',
      });
    return { success: true, data };
  }

  // GAP FIX: silent-success-on-0-rows (same bug class as deleteCareTask above).
  async deleteMarketingEntry(payload: { entryId: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('marketing')
      .from('content_calendar')
      .delete()
      .eq('entry_id', payload.entryId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Calendar entry not found.',
      });
    return { success: true };
  }

  // =====================================
  // PET CARE: WEIGH-INS, FEEDING INSTRUCTIONS, FOOD SUPPLY
  // Mirrors the FE's own 3 separate local stores exactly. The feeding-
  // guide math (RER formula) stays client-side — pure arithmetic, no
  // reason to move it server-side. Attendant/Groomer-only writes for
  // weigh-ins/food supply; Pet Owner can set their own pet's feeding
  // instructions too (same "who knows the pet's real diet" reasoning
  // the FE's own comment gives).
  // =====================================

  async recordWeighIn(payload: {
    recordedBy: string;
    petId: string;
    weightKg: number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('pet_weigh_ins')
      .insert({
        pet_id: payload.petId,
        weight_kg: payload.weightKg,
        recorded_by: payload.recordedBy,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async getLatestWeighIn(payload: {
    petId: string;
    callerId?: string;
    roleId?: number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    // GAP FIX: this used to 403 for the Pet Owner even on their own pet
    // (role 4 wasn't in the gateway's @Roles at all) — confirmed live by
    // the FE AI. Widening the role alone isn't enough: this read had zero
    // ownership check, so any Pet Owner could pass any pet_id and read
    // another owner's pet's data. Same check as setFeedingInstructions.
    if (payload.roleId === 4) {
      const { data: pet } = await adminClient
        .schema('core')
        .from('pets')
        .select('owner_id')
        .eq('pet_id', payload.petId)
        .maybeSingle();
      if (pet?.owner_id !== payload.callerId) {
        throw new RpcException({
          statusCode: 403,
          message: "You can only view your own pet's weigh-in.",
        });
      }
    }
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('pet_weigh_ins')
      .select('*')
      .eq('pet_id', payload.petId)
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || null };
  }

  // Upsert on pet_id — one active set of instructions, replaced on
  // re-entry (same as waivers), not a growing history.
  async setFeedingInstructions(payload: {
    recordedBy: string;
    roleId: number;
    petId: string;
    foodName?: string;
    gramsPerMeal?: number;
    mealsPerDay?: number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();

    // Either staff (Attendant/Groomer) records it, or the Pet Owner sets
    // it themselves for their own pet — verified server-side, same
    // pattern as every other on-behalf-of check this session.
    if (payload.roleId === 4) {
      const { data: pet } = await adminClient
        .schema('core')
        .from('pets')
        .select('owner_id')
        .eq('pet_id', payload.petId)
        .maybeSingle();
      if (pet?.owner_id !== payload.recordedBy) {
        throw new RpcException({
          statusCode: 403,
          message: 'You can only set feeding instructions for your own pet.',
        });
      }
    }

    const row = {
      food_name: payload.foodName || null,
      grams_per_meal: payload.gramsPerMeal ?? null,
      meals_per_day: payload.mealsPerDay ?? null,
      recorded_by: payload.recordedBy,
      recorded_at: new Date().toISOString(),
    };

    const { data: existing } = await adminClient
      .schema('qr_tracking')
      .from('pet_feeding_instructions')
      .select('instruction_id')
      .eq('pet_id', payload.petId)
      .maybeSingle();
    const { data, error } = existing
      ? await adminClient
          .schema('qr_tracking')
          .from('pet_feeding_instructions')
          .update(row)
          .eq('instruction_id', existing.instruction_id)
          .select()
          .single()
      : await adminClient
          .schema('qr_tracking')
          .from('pet_feeding_instructions')
          .insert({ ...row, pet_id: payload.petId })
          .select()
          .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async getFeedingInstructions(payload: {
    petId: string;
    callerId?: string;
    roleId?: number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    // GAP FIX: this read had no ownership check at all despite role 4
    // already being allowed at the gateway — any Pet Owner could pass any
    // pet_id and read another owner's pet's feeding instructions. Same
    // check setFeedingInstructions already does on write.
    if (payload.roleId === 4) {
      const { data: pet } = await adminClient
        .schema('core')
        .from('pets')
        .select('owner_id')
        .eq('pet_id', payload.petId)
        .maybeSingle();
      if (pet?.owner_id !== payload.callerId) {
        throw new RpcException({
          statusCode: 403,
          message: "You can only view your own pet's feeding instructions.",
        });
      }
    }
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('pet_feeding_instructions')
      .select('*')
      .eq('pet_id', payload.petId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || null };
  }

  // GAP FIX: the FE's own FOOD_ALERT_DAYS threshold (2 days) and dual
  // notify (Front Desk + owner, same moment — confirmed this is the
  // FE's real current behavior, not something to "fix" by staggering).
  // Reuses createNotification in-process (same service, no TCP needed)
  // — the gateway orchestration pattern is only for cross-service calls;
  // this stays inside qr-tracking since both the supply data and the
  // notification logic live here already.
  async setFoodSupply(payload: {
    recordedBy: string;
    petId: string;
    petName?: string;
    ownerName?: string;
    foodName?: string;
    foodLeftGrams: number;
    gramsPerDay?: number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const row = {
      food_name: payload.foodName || null,
      food_left_grams: payload.foodLeftGrams,
      grams_per_day: payload.gramsPerDay ?? null,
      recorded_by: payload.recordedBy,
      recorded_at: new Date().toISOString(),
      customer_notified_at: null,
      customer_notified_by: null,
    };

    const { data: existing } = await adminClient
      .schema('qr_tracking')
      .from('pet_food_supply')
      .select('supply_id')
      .eq('pet_id', payload.petId)
      .maybeSingle();
    const { data, error } = existing
      ? await adminClient
          .schema('qr_tracking')
          .from('pet_food_supply')
          .update(row)
          .eq('supply_id', existing.supply_id)
          .select()
          .single()
      : await adminClient
          .schema('qr_tracking')
          .from('pet_food_supply')
          .insert({ ...row, pet_id: payload.petId })
          .select()
          .single();
    if (error) throw new RpcException(error.message);

    const FOOD_ALERT_DAYS = 2;
    if (payload.gramsPerDay) {
      const daysLeft = payload.foodLeftGrams / payload.gramsPerDay;
      if (daysLeft <= FOOD_ALERT_DAYS) {
        const { data: pet } = await adminClient
          .schema('core')
          .from('pets')
          .select('owner_id, name')
          .eq('pet_id', payload.petId)
          .maybeSingle();
        const petName = pet?.name || payload.petName || 'This pet';
        const ownerLabel = payload.ownerName
          ? ` from ${payload.ownerName}`
          : '';
        await this.createNotification({
          audience: 'frontdesk',
          title: 'Pet food running low',
          body: `${petName}'s food${ownerLabel} lasts about ${daysLeft.toFixed(1)} day(s) — ask the owner to restock.`,
          link: 'Dashboard',
        });
        if (pet?.owner_id) {
          await this.createNotification({
            audience: `owner:${pet.owner_id}`,
            title: `${petName}'s food is running low`,
            body: `The food you left lasts about ${daysLeft.toFixed(1)} more day(s). Please bring more on your next visit.`,
          });
        }
      }
    }

    return { success: true, data };
  }

  async getFoodSupply(payload: {
    petId: string;
    callerId?: string;
    roleId?: number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    // GAP FIX: same as getLatestWeighIn/getFeedingInstructions above —
    // role 4 wasn't allowed at the gateway at all (confirmed live 403 for
    // the Pet Owner on their own pet), and even once allowed, this read
    // had no ownership check of its own.
    if (payload.roleId === 4) {
      const { data: pet } = await adminClient
        .schema('core')
        .from('pets')
        .select('owner_id')
        .eq('pet_id', payload.petId)
        .maybeSingle();
      if (pet?.owner_id !== payload.callerId) {
        throw new RpcException({
          statusCode: 403,
          message: "You can only view your own pet's food supply.",
        });
      }
    }
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('pet_food_supply')
      .select('*')
      .eq('pet_id', payload.petId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || null };
  }

  async markFoodAlertNotified(payload: { petId: string; notifiedBy: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('pet_food_supply')
      .update({
        customer_notified_at: new Date().toISOString(),
        customer_notified_by: payload.notifiedBy,
      })
      .eq('pet_id', payload.petId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'No food supply record for this pet.',
      });
    return { success: true, data };
  }

  // Staff-wide alert list — every pet whose projected days-left is at or
  // under the threshold, same FOOD_ALERT_DAYS as above.
  async getFoodAlerts() {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('pet_food_supply')
      .select('*')
      .not('grams_per_day', 'is', null);
    if (error) throw new RpcException(error.message);

    const FOOD_ALERT_DAYS = 2;
    const alerts = (data || [])
      .map((r: any) => ({
        ...r,
        days_left: r.grams_per_day ? r.food_left_grams / r.grams_per_day : null,
      }))
      .filter((r: any) => r.days_left != null && r.days_left <= FOOD_ALERT_DAYS)
      .sort((a: any, b: any) => a.days_left - b.days_left);

    return { success: true, data: alerts };
  }

  // GAP FIX: GroomingNotesPanel.jsx's groomer recommendations
  // (getGroomingRecommendations/addGroomingRecommendation) used to live
  // entirely in groomingStore.js (localStorage) — never reached the
  // backend. No FK to core.users (this project's standing no-FK
  // convention) — groomer_name is captured at write time instead, same
  // reasoning as denormalizing assigned_staff_name elsewhere, so a
  // deactivated/renamed account never breaks reading old recommendations.
  async addGroomingRecommendation(payload: {
    petId: string;
    groomerId: string;
    text: string;
    nextVisit?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data: groomer, error: groomerError } = await adminClient
      .schema('core')
      .from('users')
      .select('name')
      .eq('user_id', payload.groomerId)
      .maybeSingle();
    if (groomerError) throw new RpcException(groomerError.message);

    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('grooming_recommendations')
      .insert({
        pet_id: payload.petId,
        groomer_id: payload.groomerId,
        groomer_name: groomer?.name || 'Unknown Staff',
        text: payload.text,
        next_visit: payload.nextVisit || null,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async listGroomingRecommendations(payload: { petId: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('qr_tracking')
      .from('grooming_recommendations')
      .select('*')
      .eq('pet_id', payload.petId)
      .order('created_at', { ascending: false });
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || [] };
  }

  // =====================================
  // STAFF SHIFT SCHEDULE + ATTENDANCE
  // Moved here from the gateway (apps/api/src/staff.service.ts), same
  // reasoning as Audit Log above — no special tie to the gateway process,
  // should live alongside Facility Care/Promotions/pets-all. Logic is
  // unchanged, only HttpException -> RpcException per this microservice's
  // convention.
  // =====================================

  private static readonly SERVICE_TYPE_NAMES_FOR_STAFF: Record<number, string> =
    {
      1: 'grooming',
      2: 'boarding',
      3: 'daycare',
      4: 'training',
      5: 'vet_consultations',
      6: 'essentials',
    };

  // Minutes of leeway after the scheduled shift_start before a clock-in
  // counts as 'late' — business decision, confirmed this session.
  private static readonly LATE_GRACE_MINUTES = 10;

  async getStaffSchedule(payload: { token: string; staffId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('staff')
      .from('shift_schedule')
      .select('*')
      .eq('staff_id', payload.staffId)
      .order('day_of_week', { ascending: true });
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || [] };
  }

  // GAP FIX: N+1 pattern — Manager's Staff tab + Dashboard staff-status
  // widget were each calling GET /staff/schedule/:staff_id once per
  // roster entry (40+ staff = 40+ requests just to render one screen).
  // One bulk call instead, same table/RLS as getStaffSchedule above, just
  // .in() instead of .eq(), chunked at 150 per request. Keyed by staff_id
  // so the FE can do a direct map lookup per roster row.
  async getStaffScheduleBulk(payload: { token: string; staffIds: string[] }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const CHUNK_SIZE = 150;
    const chunks: string[][] = [];
    for (let i = 0; i < payload.staffIds.length; i += CHUNK_SIZE)
      chunks.push(payload.staffIds.slice(i, i + CHUNK_SIZE));

    const results = await Promise.all(
      chunks.map((chunk) =>
        client
          .schema('staff')
          .from('shift_schedule')
          .select('*')
          .in('staff_id', chunk)
          .order('day_of_week', { ascending: true }),
      ),
    );
    const rows: any[] = [];
    for (const { data, error } of results) {
      if (error) throw new RpcException(error.message);
      rows.push(...(data || []));
    }

    const data: Record<string, any[]> = {};
    for (const staffId of payload.staffIds) data[staffId] = [];
    for (const r of rows) {
      const bucket = data[r.staff_id] ?? (data[r.staff_id] = []);
      bucket.push(r);
    }
    return { success: true, data };
  }

  async setStaffSchedule(payload: {
    token: string;
    staffId: string;
    schedule: {
      day_of_week: number;
      shift_start?: string;
      shift_end?: string;
      is_day_off?: boolean;
    };
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const body = payload.schedule;

    const { data, error } = await client
      .schema('staff')
      .from('shift_schedule')
      .upsert(
        {
          staff_id: payload.staffId,
          day_of_week: body.day_of_week,
          shift_start: body.is_day_off ? null : (body.shift_start ?? null),
          shift_end: body.is_day_off ? null : (body.shift_end ?? null),
          is_day_off: body.is_day_off ?? false,
          updated_by: authUser.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'staff_id,day_of_week' },
      )
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  private async resolveMarkedByNames(rows: any[]) {
    const markerIds = [
      ...new Set(rows.map((r: any) => r.marked_by).filter(Boolean)),
    ];
    if (markerIds.length === 0) return new Map<string, string>();
    // Admin client: a Front Desk record resolving a Manager's name (or
    // vice versa) is a cross-user read, which core.users RLS silently
    // filters to zero rows for a user-scoped client — same fix applied
    // to listCareCompletions/getBelongings/booking.service.ts earlier
    // this session.
    const adminClient = SupabaseFactory.createAdminClient();
    const { data: markers, error } = await adminClient
      .schema('core')
      .from('users')
      .select('user_id, name')
      .in('user_id', markerIds);
    if (error) throw new RpcException(error.message);
    return new Map((markers || []).map((m: any) => [m.user_id, m.name]));
  }

  async getStaffAttendance(payload: { token: string; staffId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('staff')
      .from('attendance')
      .select('*')
      .eq('staff_id', payload.staffId)
      .order('date', { ascending: false });
    if (error) throw new RpcException(error.message);

    const rows = data || [];
    const markerMap = await this.resolveMarkedByNames(rows);
    return {
      success: true,
      data: rows.map((r: any) => ({
        ...r,
        marked_by: r.marked_by ? markerMap.get(r.marked_by) || 'Unknown' : null,
      })),
    };
  }

  // GAP FIX: same N+1 pattern as getStaffScheduleBulk above, same fix —
  // one call instead of one per roster entry. Keyed by staff_id.
  async getStaffAttendanceBulk(payload: { token: string; staffIds: string[] }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const CHUNK_SIZE = 150;
    const chunks: string[][] = [];
    for (let i = 0; i < payload.staffIds.length; i += CHUNK_SIZE)
      chunks.push(payload.staffIds.slice(i, i + CHUNK_SIZE));

    const results = await Promise.all(
      chunks.map((chunk) =>
        client
          .schema('staff')
          .from('attendance')
          .select('*')
          .in('staff_id', chunk)
          .order('date', { ascending: false }),
      ),
    );
    const rows: any[] = [];
    for (const { data, error } of results) {
      if (error) throw new RpcException(error.message);
      rows.push(...(data || []));
    }

    const markerMap = await this.resolveMarkedByNames(rows);
    const data: Record<string, any[]> = {};
    for (const staffId of payload.staffIds) data[staffId] = [];
    for (const r of rows) {
      const bucket = data[r.staff_id] ?? (data[r.staff_id] = []);
      bucket.push({
        ...r,
        marked_by: r.marked_by ? markerMap.get(r.marked_by) || 'Unknown' : null,
      });
    }
    return { success: true, data };
  }

  async clockIn(payload: { token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    const { data: existing, error: existingError } = await client
      .schema('staff')
      .from('attendance')
      .select('attendance_id')
      .eq('staff_id', authUser.id)
      .eq('date', today)
      .maybeSingle();
    if (existingError) throw new RpcException(existingError.message);
    if (existing)
      throw new RpcException({
        statusCode: 409,
        message: 'Already clocked in today.',
      });

    const dayOfWeek = now.getDay(); // 0=Sun..6=Sat, same convention as facility.care_tasks.weekdays
    const { data: schedule } = await client
      .schema('staff')
      .from('shift_schedule')
      .select('shift_start, is_day_off')
      .eq('staff_id', authUser.id)
      .eq('day_of_week', dayOfWeek)
      .maybeSingle();

    let status = 'on_time';
    if (schedule?.shift_start && !schedule.is_day_off) {
      const [h, m] = schedule.shift_start.split(':').map(Number);
      const scheduledStart = new Date(now);
      scheduledStart.setHours(h, m, 0, 0);
      const graceDeadline = new Date(
        scheduledStart.getTime() + QrTrackingService.LATE_GRACE_MINUTES * 60000,
      );
      if (now > graceDeadline) status = 'late';
    }

    const { data, error } = await client
      .schema('staff')
      .from('attendance')
      .insert({
        staff_id: authUser.id,
        date: today,
        clock_in: now.toISOString(),
        status,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async clockOut(payload: { token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const today = new Date().toISOString().slice(0, 10);

    const { data: todayRow, error: fetchError } = await client
      .schema('staff')
      .from('attendance')
      .select('attendance_id, clock_out')
      .eq('staff_id', authUser.id)
      .eq('date', today)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!todayRow)
      throw new RpcException({
        statusCode: 404,
        message: 'No clock-in record for today.',
      });
    if (todayRow.clock_out)
      throw new RpcException({
        statusCode: 409,
        message: 'Already clocked out today.',
      });

    const { data, error } = await client
      .schema('staff')
      .from('attendance')
      .update({
        clock_out: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('attendance_id', todayRow.attendance_id)
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async markAttendance(payload: {
    token: string;
    staffId: string;
    mark: {
      date: string;
      status: string;
      clock_in?: string;
      clock_out?: string;
    };
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    const body = payload.mark;

    const toTimestamp = (hhmm?: string) => {
      if (!hhmm) return null;
      const parts = hhmm.split(':').map(Number);
      const d = new Date(body.date + 'T00:00:00');
      d.setHours(parts[0] ?? 0, parts[1] ?? 0, 0, 0);
      return d.toISOString();
    };

    const { data, error } = await client
      .schema('staff')
      .from('attendance')
      .upsert(
        {
          staff_id: payload.staffId,
          date: body.date,
          status: body.status,
          clock_in: toTimestamp(body.clock_in),
          clock_out: toTimestamp(body.clock_out),
          marked_by: authUser.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'staff_id,date' },
      )
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async getStaffAssignments(payload: { token: string; staffId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data: bookings, error } = await client
      .schema('booking')
      .from('bookings')
      .select('booking_id, pet_id, owner_id, service_type_id')
      .eq('assigned_staff_id', payload.staffId)
      .in('status', ['pending', 'confirmed']);
    if (error) throw new RpcException(error.message);

    const rows = bookings || [];
    const petIds = [...new Set(rows.map((b: any) => b.pet_id).filter(Boolean))];
    const ownerIds = [
      ...new Set(rows.map((b: any) => b.owner_id).filter(Boolean)),
    ];

    // GAP FIX: a staff member's real assigned pending/confirmed bookings
    // can exceed the ~150-id ceiling a plain .in() URL can carry (confirmed
    // live: one real seeded fixture account had accumulated 414 of them) --
    // same failure mode fetchInChunks already exists to solve elsewhere in
    // this file, just never applied here. Without it, a plain .in() call
    // on the full id list fails as a raw/unclassified error, which the
    // global exception filter can only mask as a generic 500.
    const [pets, owners] = await Promise.all([
      this.fetchInChunks(client, 'core', 'pets', 'pet_id, name', 'pet_id', petIds),
      this.fetchInChunks(
        client,
        'core',
        'users',
        'user_id, name, contact_number',
        'user_id',
        ownerIds,
      ),
    ]);

    const petMap = new Map((pets || []).map((p: any) => [p.pet_id, p.name]));
    const ownerMap = new Map(
      (owners || []).map((o: any) => [
        o.user_id,
        { name: o.name, contact_number: o.contact_number },
      ]),
    );

    return {
      success: true,
      data: rows.map((b: any) => {
        const owner = ownerMap.get(b.owner_id);
        return {
          booking_id: b.booking_id,
          pet_id: b.pet_id,
          pet_name: petMap.get(b.pet_id) || 'Unknown Pet',
          owner_name: owner?.name || 'Unknown Owner',
          owner_contact_number: owner?.contact_number || null,
          service:
            QrTrackingService.SERVICE_TYPE_NAMES_FOR_STAFF[b.service_type_id] ||
            String(b.service_type_id),
        };
      }),
    };
  }

  // =====================================
  // PUBLIC LANDING PAGE HIGHLIGHTS
  // No new business logic — reuses the exact same queries
  // getExecutiveDashboard (total_active_pets_today, avgRating) and
  // getFeedback (owner_name/rating/comments) already compute correctly,
  // just without a role gate. Admin client: this is a public,
  // unauthenticated endpoint with no token to scope a user-client to.
  // Names are reduced to "First L." here, server-side — never send the
  // full name to this endpoint's caller in the first place, since it's
  // public.
  // =====================================
  private firstNameLastInitial(fullName: string): string {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    const first = parts[0];
    if (!first) return 'Pawsitive Customer';
    if (parts.length === 1) return first;
    const last = parts.at(-1) ?? '';
    return `${first} ${last.charAt(0)}.`;
  }

  async getLandingHighlights() {
    const adminClient = SupabaseFactory.createAdminClient();

    // Same query as total_active_pets_today in getExecutiveDashboard.
    const { count: totalPets } = await adminClient
      .schema('qr_tracking')
      .from('service_requests')
      .select('*', { count: 'exact', head: true })
      .in('status', ['checked_in', 'under_care']);

    // Same average-rating computation as getExecutiveDashboard's avgRating.
    const { data: allRatings } = await adminClient
      .schema('qr_tracking')
      .from('feedback')
      .select('rating');
    let averageRating = 0;
    if (allRatings && allRatings.length > 0) {
      const sum = allRatings.reduce(
        (acc: number, r: any) => acc + (Number(r.rating) || 0),
        0,
      );
      averageRating = sum / allRatings.length;
    }

    // Same feedback shape as getFeedback, highest-rated first — fetch a
    // wider pool than needed (30) so filtering out entries with no
    // written comment still leaves a full set of real testimonials.
    // rating >= 4 floor: this is a public-facing testimonial widget, so a
    // negative review must never surface here no matter how few positive
    // reviews exist to otherwise crowd it out.
    const { data: feedbackRows } = await adminClient
      .schema('qr_tracking')
      .from('feedback')
      .select('owner_id, rating, comments')
      .gte('rating', 4)
      .order('rating', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(30);

    const rows = (feedbackRows || [])
      .filter((f: any) => f.comments && String(f.comments).trim().length > 0)
      .slice(0, 6);
    const ownerIds = [
      ...new Set(rows.map((f: any) => f.owner_id).filter(Boolean)),
    ];
    let ownerMap = new Map<string, string>();
    if (ownerIds.length > 0) {
      const { data: owners } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, name')
        .in('user_id', ownerIds);
      ownerMap = new Map((owners || []).map((o: any) => [o.user_id, o.name]));
    }

    const testimonials = rows.map((f: any) => ({
      name: this.firstNameLastInitial(
        ownerMap.get(f.owner_id) || 'Pawsitive Customer',
      ),
      stars: f.rating,
      text: f.comments,
    }));

    return {
      success: true,
      total_pets: totalPets || 0,
      average_rating: Number.parseFloat(averageRating.toFixed(1)),
      testimonials,
    };
  }

  // =====================================
  // BUSINESS SETTINGS (Business Owner's Settings -> Business tab, was a
  // static placeholder with no backend behind it at all). Singleton table
  // -- one business, one row. Admin-client-only, authorization enforced
  // purely by the gateway's @Roles() guard, same pattern as
  // system.action_log/notifications.
  // =====================================

  async getBusinessSettings() {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('core')
      .from('business_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || null };
  }

  async updateBusinessSettings(
    payload: { updatedBy: string } & Record<string, any>,
  ) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data: existing, error: fetchError } = await adminClient
      .schema('core')
      .from('business_settings')
      .select('business_id')
      .limit(1)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!existing)
      throw new RpcException({
        statusCode: 404,
        message: 'Business settings row not found.',
      });

    const { updatedBy, ...rest } = payload;
    const updateData: Record<string, any> = {
      ...rest,
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await adminClient
      .schema('core')
      .from('business_settings')
      .update(updateData)
      .eq('business_id', existing.business_id)
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }
}
