import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import {
  SupabaseFactory,
  EncryptionUtil,
  parsePagination,
  verifySupabaseUserRpc,
  createSignedUrlMap,
  rangeOrEmpty,
} from '@app/common';
import {
  computeBookingPrice,
  GROOMING_SIZES,
  GROOMING_TYPES,
  GROOMING_PRICING,
  HOTEL_STAY_TYPES,
  HOTEL_PRICING,
  TRAINING_PRICING,
  DAYCARE_BASE_PRICE,
  ADDON_PRICES,
  GROOMING_ADDON_KEYS,
  BOARDING_ADDON_KEYS,
  VET_ADDON_KEYS,
  DAYCARE_ADDON_KEYS,
  VET_MEDICATION_PRICE,
} from './booking-pricing';

// GAP FIX: companion to the per-service-type add_ons nesting below --
// builds a {key: price} slice of ADDON_PRICES for one service type's key
// list, with an optional override map for keys that collide across
// service types (currently only vet's "medication").
function addOnsForKeys(
  keys: string[],
  overrides: Record<string, number | null> = {},
): Record<string, number | null> {
  return keys.reduce(
    (acc, key) => {
      acc[key] =
        (key in overrides ? overrides[key] : ADDON_PRICES[key]) ?? null;
      return acc;
    },
    {} as Record<string, number | null>,
  );
}

@Injectable()
export class BookingService {
  // GAP FIX: getBookingList/getMyBookings returned bare service_type_id/
  // pet_id/owner_id with no way for a staff-facing list UI to display a
  // name — every other list endpoint in this codebase that returns a
  // service_type_id (inventory-service's getServiceSupplies/
  // getProjectedShortages) or a pet_id/owner_id (qr-tracking's
  // getFeedback/getDailyActivity) already resolves it to a name
  // server-side before returning. These two were the outliers. Same
  // SERVICE_TYPE_MAP values as inventory-service.service.ts (kept in
  // sync manually — no shared constants file exists across apps yet).
  private static readonly SERVICE_TYPE_NAMES: { [id: number]: string } = {
    1: 'grooming',
    2: 'boarding',
    3: 'daycare',
    4: 'training',
    5: 'vet_consultations',
    6: 'essentials',
  };

  // Reverse of the above, same keys as checkSlotAvailability's/
  // createPendingBooking's own inline maps — kept as one shared map now
  // that a third place needs it. Note: the FE's internal labels ('hotel',
  // 'vet') are translated to these exact strings before they ever reach
  // the backend (ServiceBookingPage.jsx's BACKEND_SERVICE_TYPE) — the
  // same translation applies to availability blocks.
  private static readonly SERVICE_TYPE_IDS: { [name: string]: number } = {
    grooming: 1,
    boarding: 2,
    daycare: 3,
    training: 4,
    vet_consultations: 5,
    essentials: 6,
  };

  // GAP FIX: auto-balanced staff assignment. Only grooming routes to a
  // groomer; every other service type is attendant-type work, per
  // explicit business decision (not guessed). Tracking/display only —
  // does NOT gate who can confirm a booking (Front Desk/BO only, unchanged).
  private static readonly SPECIALIZATION_BY_SERVICE_TYPE: {
    [id: number]: 'attendant' | 'groomer';
  } = {
    1: 'groomer',
    2: 'attendant',
    3: 'attendant',
    4: 'attendant',
    5: 'attendant',
    6: 'attendant',
  };

  // GAP FIX: fixed reservation fee, same amount for every booking
  // regardless of service type — a deliberate business decision, not
  // computed. Every booking's full price (total_price, client-provided
  // — the backend has no pricing-table mirror yet) is only recognized
  // as revenue once, in full, when the booking's service request
  // actually completes; this fee is just a secured deposit, never
  // separately counted as revenue itself.
  private static readonly RESERVATION_FEE = 100;

  // GAP FIX: same HeadersOverflowError class already fixed 3x in
  // inventory-service's getCustomerPurchasePatterns — an .in() filter with
  // enough UUIDs exceeds undici's ~16KB header limit and the request fails
  // outright. Discovered here the same way: getBookingList's resolveNames
  // was building unbounded .in() filters from ALL pet/owner/staff/booking
  // ids across the full list — fine at small page_size, silently broken
  // once the real table (1000+ bookings) gets fetched with a large one,
  // exactly what Front Desk's check-in flow needs. Chunking generically so
  // every .in() lookup here (and any added later) gets the same safety.
  private async fetchChunked(
    makeQuery: () => any,
    column: string,
    ids: string[],
    select: string,
  ): Promise<any[]> {
    const CHUNK_SIZE = 150;
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      chunks.push(ids.slice(i, i + CHUNK_SIZE));
    }
    const results = await Promise.all(
      chunks.map((chunk) => makeQuery().select(select).in(column, chunk)),
    );
    const rows: any[] = [];
    for (const { data, error } of results) {
      if (error) throw new RpcException(error.message);
      rows.push(...(data || []));
    }
    return rows;
  }

  // GAP FIX: service_request_id/status used to be bundled under the same
  // `owners` flag as owner_name — fine for getBookingList (staff list,
  // wants both), wrong for getMyBookings, which needs service_request_id
  // (a Pet Owner has no other way to learn it, and POST /feedback
  // requires it) but not owner_name (redundant on your own bookings).
  // `serviceRequest` defaults to `opts.owners` when omitted, so
  // getBookingList's existing call is completely unchanged — only
  // getMyBookings opts in explicitly.
  // GAP FIX: extracted out of the discounted_total nested ternary below,
  // same computation, just as a named statement instead of inline.
  private resolveDiscountedTotal(b: any): number | null {
    if (b.total_price == null) return null;
    if (b.discount_status !== 'approved') return b.total_price;
    return Math.round((b.total_price - (b.discount_amount || 0)) * 100) / 100;
  }

  private async resolveNames(
    client: any,
    bookings: any[],
    opts: { owners: boolean; serviceRequest?: boolean },
  ) {
    const includeServiceRequest = opts.serviceRequest ?? opts.owners;
    const petIds = [...new Set(bookings.map((b) => b.pet_id).filter(Boolean))];
    const ownerIds = opts.owners
      ? [...new Set(bookings.map((b) => b.owner_id).filter(Boolean))]
      : [];
    const staffIds = [
      ...new Set(bookings.map((b) => b.assigned_staff_id).filter(Boolean)),
    ];
    // GAP FIX: Front Desk's real Check-In action needs qr_string (=
    // pets.qr_code_id, confirmed identical in generatePetQrCode/
    // lookupPetByQr) + service_request_id, neither of which existed
    // anywhere in this response before. service_request_id only exists
    // for already-confirmed bookings (the ITIL trigger creates it on
    // confirm) — absent/null here correctly means "not confirmed yet,
    // can't check in."
    const bookingIds = includeServiceRequest
      ? [...new Set(bookings.map((b) => b.booking_id).filter(Boolean))]
      : [];

    // GAP FIX: assigned_staff_name was silently resolving to "Unknown
    // Staff" for every booking — confirmed live. core.users RLS lets a
    // caller read their own row, but not another user's row: a Front Desk
    // client reading a Groomer's name (or a Groomer reading a Pet Owner's
    // name) got zero rows back, not an error, so it always fell to the
    // fallback label. Confirmed live the same way for owner_name (a real
    // Groomer's booking list showed "Unknown Owner" on every row, not just
    // some) — the original comment here assumed pet-owner rows read fine
    // cross-user, which turned out false, so both lookups need the admin
    // client, not just staff. Same fix applied to listCareCompletions/
    // getBelongings in qr-tracking.service.ts, same root cause.
    const adminClient = SupabaseFactory.createAdminClient();

    // GAP FIX (query performance): ownerIds and staffIds used to be two
    // fully independent fetchChunked calls against the exact same table
    // (core.users) -- confirmed live this was part of why getBookingList/
    // getMyBookings run slow (4.5-8s at real page sizes, flagged in
    // WaiversPage.jsx's own comment). Merging into one combined id set
    // halves the round trips this accounts for, with zero behavior change:
    // a Map lookup by user_id doesn't care which original list an id came
    // from, and the two sets are disjoint in practice anyway (owners are
    // role 4, staff are role 2/3/5).
    const userIds = [...new Set([...ownerIds, ...staffIds])];

    const [petsRows, usersRows, requestsRows, waiversRows, styleRefRows] =
      await Promise.all([
        this.fetchChunked(
          () => client.schema('core').from('pets'),
          'pet_id',
          petIds,
          'pet_id, name, qr_code_id',
        ),
        this.fetchChunked(
          () => adminClient.schema('core').from('users'),
          'user_id',
          userIds,
          'user_id, name',
        ),
        this.fetchChunked(
          () => client.schema('qr_tracking').from('service_requests'),
          'booking_id',
          bookingIds,
          'request_id, booking_id, status',
        ),
        // GAP FIX: Pet Owner had no way to find out a waiver was rejected —
        // My Bookings never exposed it. New flow: rejected falls back to
        // manual-at-check-in automatically, so this is shown as a note, not
        // a re-upload prompt.
        this.fetchChunked(
          () => adminClient.schema('booking').from('waivers'),
          'booking_id',
          bookingIds,
          'booking_id, status, reject_reason',
        ),
        // GAP FIX: style-reference photo/notes (ServiceBookingPage.jsx)
        // used to stay in the owner's own browser storage, never reaching
        // the groomer's Grooming Notes panel at all.
        this.fetchChunked(
          () => adminClient.schema('booking').from('style_references'),
          'booking_id',
          bookingIds,
          'booking_id, notes, image_path',
        ),
      ]);

    const petNameMap = new Map(petsRows.map((p: any) => [p.pet_id, p.name]));
    const petQrMap = new Map(
      petsRows.map((p: any) => [p.pet_id, p.qr_code_id]),
    );
    const userNameMap = new Map(usersRows.map((u: any) => [u.user_id, u.name]));
    const ownerNameMap = userNameMap;
    const staffNameMap = userNameMap;
    const serviceRequestMap = new Map(
      requestsRows.map((r: any) => [r.booking_id, r.request_id]),
    );
    const waiverStatusMap = new Map(
      waiversRows.map((w: any) => [w.booking_id, w.status]),
    );
    const waiverRejectReasonMap = new Map(
      waiversRows.map((w: any) => [w.booking_id, w.reject_reason]),
    );
    // GAP FIX: service_request_id alone doesn't tell the FE whether a pet
    // has already been checked in — that's this separate, more granular
    // lifecycle status (confirmed -> checked_in -> ...), not the booking's
    // own status. Without it there's no way to know whether to show
    // Check-In, hide it because it already happened, or show Check-Out
    // instead.
    const serviceRequestStatusMap = new Map(
      requestsRows.map((r: any) => [r.booking_id, r.status]),
    );
    const styleRefNotesMap = new Map(
      styleRefRows.map((s: any) => [s.booking_id, s.notes]),
    );
    const styleRefImagePathMap = new Map(
      styleRefRows.map((s: any) => [s.booking_id, s.image_path]),
    );
    const styleRefSignedUrlByPath = await createSignedUrlMap(
      adminClient.storage,
      BookingService.STYLE_REFERENCES_BUCKET,
      styleRefRows.map((s: any) => s.image_path),
      600,
    );

    return bookings.map((b) => ({
      ...b,
      service_type:
        BookingService.SERVICE_TYPE_NAMES[b.service_type_id] ||
        String(b.service_type_id),
      pet_name: petNameMap.get(b.pet_id) || 'Unknown Pet',
      // total_price itself is never overwritten by a discount — this is the
      // only place the "real payable amount" is computed for display.
      discounted_total: this.resolveDiscountedTotal(b),
      ...(opts.owners
        ? { owner_name: ownerNameMap.get(b.owner_id) || 'Unknown Owner' }
        : {}),
      assigned_staff_name: b.assigned_staff_id
        ? staffNameMap.get(b.assigned_staff_id) || 'Unknown Staff'
        : null,
      ...(includeServiceRequest
        ? {
            pet_qr_code_id: petQrMap.get(b.pet_id) || null,
            service_request_id: serviceRequestMap.get(b.booking_id) || null,
            service_request_status:
              serviceRequestStatusMap.get(b.booking_id) || null,
            waiver_status: waiverStatusMap.get(b.booking_id) || null,
            waiver_reject_reason:
              waiverRejectReasonMap.get(b.booking_id) || null,
            style_reference_notes: styleRefNotesMap.get(b.booking_id) || null,
            style_reference_image_url: (() => {
              const path = styleRefImagePathMap.get(b.booking_id);
              return path ? styleRefSignedUrlByPath.get(path) || null : null;
            })(),
          }
        : {}),
    }));
  }

  // Balanced auto-assignment: among role_id 3 staff whose specialization
  // matches this service type, pick whoever currently has the fewest
  // active (pending/confirmed) bookings assigned to them. Count-then-pick
  // has a small theoretical race window under near-simultaneous
  // submissions — acceptable at this system's real scale; not worth a
  // locking/queue mechanism that nothing here actually needs yet.
  // GAP FIX (confirmed business decision): this never knew whether a
  // candidate was actually scheduled to work the booking's date — it
  // could (and did) hand a booking to whoever had the lowest total
  // load, even if they're not in that day at all. staff.shift_schedule
  // is the only data available for a future date (attendance is only
  // ever recorded same-day/after, never ahead of time), and it's a
  // recurring day-of-week pattern, not per-calendar-date — and
  // confirmed live, barely populated (most staff have zero rows at
  // all, the ones that do only cover 1-2 days). So this can only
  // exclude an explicit day-off, never require proof of being
  // scheduled: a missing row means "unknown", not "not working".
  // 15-minute payment-proof-upload window. GAP FIX: a pending booking used
  // to block its exact slot forever (no expiry existed at all), which is
  // real lost revenue -- a non-paying customer's abandoned slot stayed
  // dead until someone manually cancelled it. Lazy-checked, no cron (same
  // pattern as live-updates' 7-day purge) -- called right before a slot
  // is checked/claimed, scoped to exactly that slot, not a sweep of the
  // whole table. 'expired' is deliberately distinct from 'cancelled': a
  // customer/staff who genuinely cancels should never be silently
  // reinstated by a late proof upload, but an 'expired' one should be,
  // if the slot is still unclaimed (see checkBookingForProofUpload below).
  // GAP FIX, 2026-12-01: returns the rows it just expired (instead of
  // notifying them itself) so its one caller, createPendingBooking, can
  // decide which email fits -- if a new booking goes on to actually claim
  // this exact slot right after, the dispossessed owner gets the more
  // definitive "your booking was cancelled, this slot was given to another
  // customer" email instead of the generic "released, might still be free"
  // one (which would be actively misleading once someone else already has it).
  private async expireStaleBookingForSlot(
    adminClient: any,
    serviceTypeId: number,
    bookingDate: string,
    appointmentTime: string,
  ): Promise<{ booking_id: string; owner_id: string }[]> {
    // GAP FIX, 2026-12-01: this used to only expire 'pending' rows, so a
    // booking Front Desk confirmed WITHOUT payment ever being verified held
    // its slot forever -- confirming never checked/cleared payment_deadline,
    // but this query's own .eq('status', 'pending') meant a confirmed one
    // could never be caught by it either. Widening to 'confirmed' too lets
    // the exact same 15-minute window (never reset/extended by confirming,
    // see payment_deadline's own lifecycle above) keep applying after
    // confirm: if proof still isn't in by the original deadline, it expires
    // and frees the slot exactly like an unconfirmed one always has.
    // checkBookingForProofUpload's reinstate-if-still-free path already
    // handles the rest generically (reinstates to 'pending', same as today).
    const { data: expiredRows } = await adminClient
      .schema('booking')
      .from('bookings')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('service_type_id', serviceTypeId)
      .eq('booking_date', bookingDate)
      .eq('appointment_time', appointmentTime)
      .in('status', ['pending', 'confirmed'])
      .eq('payment_status', 'unpaid')
      .lt('payment_deadline', new Date().toISOString())
      .select('booking_id, owner_id');
    return expiredRows || [];
  }

  // GAP FIX, 2026-12-01: lets the Pet Owner know their slot was actually
  // released, instead of them finding out only by noticing nothing happened
  // after they forgot to upload proof. Shared by all 3 lazy-expire call
  // sites below -- each is scoped differently (one slot, one date, one
  // owner's whole list) but the notification itself is identical either way.
  private async notifyExpiredBookings(
    rows: { booking_id: string; owner_id: string }[] | null | undefined,
  ): Promise<void> {
    for (const row of rows || []) {
      await this.sendOwnerEmail(
        row.owner_id,
        'Your Reservation Was Released',
        `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e0e0e0; padding: 20px; border-radius: 10px;">
            <h2 style="color: #2c3e50; border-bottom: 2px solid #f1c40f; padding-bottom: 10px;">Your Reservation Was Released</h2>
            <p>Hi there,</p>
            <p>We didn't receive your payment proof in time, so this booking's time slot has been released and may now be taken by someone else.</p>
            <div style="background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <p style="margin: 5px 0;"><strong>Booking Reference ID:</strong> ${row.booking_id}</p>
            </div>
            <p>If the slot hasn't been taken yet, you can still log in and upload payment proof on this same booking to try to keep it. Otherwise, you're welcome to submit a new booking.</p>
            <hr style="border: none; border-top: 1px solid #e0e0e0; margin-top: 20px;" />
            <p style="font-size: 12px; color: #7f8c8d; text-align: center;">Pawsitive Pet Hotel, Inc. • Automated System Notification</p>
          </div>
        `,
        'Slot-released',
      );
    }
  }

  // GAP FIX, 2026-12-01: the definitive counterpart to notifyExpiredBookings
  // above -- used only when a new booking has just actually claimed the
  // exact slot a stale one lost, so there's no ambiguity left ("might still
  // be free" would be actively wrong here). Deliberately phrased as this
  // booking now being cancelled, since from the dispossessed owner's point
  // of view that's what happened -- it supersedes whatever their earlier
  // "Your Booking is Confirmed!" email (if they'd gotten that far) told them.
  private async notifyDispossessedBookings(
    rows: { booking_id: string; owner_id: string }[] | null | undefined,
  ): Promise<void> {
    for (const row of rows || []) {
      await this.sendOwnerEmail(
        row.owner_id,
        'Your Booking Has Been Cancelled',
        `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e0e0e0; padding: 20px; border-radius: 10px;">
            <h2 style="color: #2c3e50; border-bottom: 2px solid #f1c40f; padding-bottom: 10px;">Your Booking Has Been Cancelled</h2>
            <p>Hi there,</p>
            <p>We didn't receive your payment proof in time, so this booking's time slot was released -- and it has now been booked by another customer. This booking is <strong>cancelled</strong> and can no longer be reinstated.</p>
            <div style="background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <p style="margin: 5px 0;"><strong>Booking Reference ID:</strong> ${row.booking_id}</p>
            </div>
            <p>If this was a mistake, you're welcome to submit a new booking for a different available slot.</p>
            <hr style="border: none; border-top: 1px solid #e0e0e0; margin-top: 20px;" />
            <p style="font-size: 12px; color: #7f8c8d; text-align: center;">Pawsitive Pet Hotel, Inc. • Automated System Notification</p>
          </div>
        `,
        'Booking-cancelled-slot-given-away',
      );
    }
  }

  // Same lazy-expire, scoped to a whole date+service_type instead of one
  // exact time -- used by checkSlotAvailability, which checks every slot
  // on a given day at once rather than one specific time.
  private async expireStaleBookingsForDate(
    serviceTypeId: number,
    bookingDate: string,
  ): Promise<void> {
    const adminClient = SupabaseFactory.createAdminClient();
    // GAP FIX, 2026-12-01: see expireStaleBookingForSlot above -- same
    // widening, same reason (a Front-Desk-confirmed-but-unpaid booking now
    // expires on its original deadline too, instead of holding its slot
    // forever).
    const { data: expiredRows } = await adminClient
      .schema('booking')
      .from('bookings')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('service_type_id', serviceTypeId)
      .eq('booking_date', bookingDate)
      .in('status', ['pending', 'confirmed'])
      .eq('payment_status', 'unpaid')
      .lt('payment_deadline', new Date().toISOString())
      .select('booking_id, owner_id');
    await this.notifyExpiredBookings(expiredRows);
  }

  // GAP FIX companion: the proof-upload path (see payments.controller.ts's
  // uploadProof, chained from the gateway before billingClient) needs to
  // decide what happens when a Pet Owner uploads proof for a booking that
  // already expired. Three real outcomes, no new FE needed for any of
  // them -- see CLAUDE.md-style reasoning in the handoff: (1) still
  // 'pending'/other -- nothing to do, proceed normally; (2) 'expired' and
  // the slot is still unclaimed -- silently reinstate, the proof upload
  // then proceeds as if nothing happened; (3) 'expired' (or genuinely
  // 'cancelled') and the slot was reclaimed by a different active booking
  // -- reject with a clear message, Pet Owner self-serves a new booking
  // through the existing booking form, no reschedule feature needed.
  async checkBookingForProofUpload(payload: {
    bookingId: string;
  }): Promise<void> {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data: booking, error } = await adminClient
      .schema('booking')
      .from('bookings')
      .select(
        'booking_id, status, service_type_id, booking_date, appointment_time',
      )
      .eq('booking_id', payload.bookingId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!booking)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found.',
      });

    if (booking.status === 'cancelled') {
      throw new RpcException({
        statusCode: 409,
        message:
          'This booking has been cancelled and can no longer accept payment proof.',
      });
    }

    // GAP FIX (caught live, before shipping -- not a stale-test issue):
    // originally only cleared payment_deadline inside the 'expired' branch
    // below. That left a worse, silent bug for the NORMAL on-time case
    // too: payment_status stays 'unpaid' until staff actually
    // approves/rejects (flipReferencePaymentStatus only runs then), so a
    // booking that got real proof uploaded well within the 15 minutes
    // could still get auto-expired later if staff simply took longer than
    // the remaining window to review it -- punishing a customer who did
    // everything right. Clearing the deadline here, unconditionally, the
    // moment proof is accepted for upload (any status except a hard
    // reject), closes both paths with one fix: it permanently exempts
    // this booking from every expire check above and in
    // checkSlotAvailability/getMyBookings (all three compare
    // payment_deadline with .lt(), which is never true against NULL).
    if (booking.status !== 'expired') {
      const { error: clearError } = await adminClient
        .schema('booking')
        .from('bookings')
        .update({ payment_deadline: null })
        .eq('booking_id', booking.booking_id);
      if (clearError) throw new RpcException(clearError.message);
      return; // pending/confirmed/etc., on time -- nothing else to do
    }

    const { data: conflict, error: conflictError } = await adminClient
      .schema('booking')
      .from('bookings')
      .select('booking_id')
      .eq('service_type_id', booking.service_type_id)
      .eq('booking_date', booking.booking_date)
      .eq('appointment_time', booking.appointment_time)
      .in('status', ['pending', 'confirmed', 'in_progress'])
      .neq('booking_id', booking.booking_id)
      .maybeSingle();
    if (conflictError) throw new RpcException(conflictError.message);

    if (conflict) {
      throw new RpcException({
        statusCode: 409,
        message:
          'This time slot is no longer available (the reservation window passed and someone else booked it). Please submit a new booking.',
      });
    }

    // Slot still unclaimed -- reinstate silently and clear the deadline in
    // the same write, the proof upload proceeds normally right after this.
    const { error: reinstateError } = await adminClient
      .schema('booking')
      .from('bookings')
      .update({
        status: 'pending',
        payment_deadline: null,
        updated_at: new Date().toISOString(),
      })
      .eq('booking_id', booking.booking_id);
    if (reinstateError) throw new RpcException(reinstateError.message);
  }

  private async assignBalancedStaff(
    adminClient: any,
    serviceTypeId: number,
    bookingDate: string,
  ): Promise<string | null> {
    const specialization =
      BookingService.SPECIALIZATION_BY_SERVICE_TYPE[serviceTypeId];
    if (!specialization) return null;

    // GAP FIX: this candidate pool had no is_active filter at all, so a
    // deactivated groomer/attendant could still be auto-assigned real
    // bookings going forward -- confirmed live (AI-layer dev's own test
    // account, deactivated, got auto-assigned a brand-new booking).
    // reassignStaff's manual path already checks is_active (its own
    // "staff_id must be a real, active Attendant/Groomer account" 400) --
    // this was the one path that didn't.
    const { data: eligibleStaff, error: staffError } = await adminClient
      .schema('core')
      .from('users')
      .select('user_id')
      .eq('role_id', 3)
      .eq('is_active', true)
      .eq('specialization', specialization);

    if (staffError || !eligibleStaff || eligibleStaff.length === 0) return null;

    const dayOfWeek = new Date(`${bookingDate}T00:00:00Z`).getUTCDay();
    const { data: daysOff } = await adminClient
      .schema('staff')
      .from('shift_schedule')
      .select('staff_id')
      .eq('day_of_week', dayOfWeek)
      .eq('is_day_off', true)
      .in(
        'staff_id',
        eligibleStaff.map((s: any) => s.user_id),
      );
    const excludedStaffIds = new Set(
      (daysOff || []).map((d: any) => d.staff_id),
    );
    const schedulableStaff = eligibleStaff.filter(
      (s: any) => !excludedStaffIds.has(s.user_id),
    );
    if (schedulableStaff.length === 0) return null;

    const { data: activeBookings, error: loadError } = await adminClient
      .schema('booking')
      .from('bookings')
      .select('assigned_staff_id')
      .in('status', ['pending', 'confirmed'])
      .in(
        'assigned_staff_id',
        schedulableStaff.map((s: any) => s.user_id),
      );

    if (loadError) return null;

    const loadByStaff = new Map<string, number>(
      schedulableStaff.map((s: any) => [s.user_id, 0]),
    );
    for (const b of activeBookings || []) {
      if (b.assigned_staff_id)
        loadByStaff.set(
          b.assigned_staff_id,
          (loadByStaff.get(b.assigned_staff_id) || 0) + 1,
        );
    }

    const sorted = [...loadByStaff.entries()].sort(
      (a, b) => a[1] - b[1] || a[0].localeCompare(b[0]),
    );
    const winner = sorted[0];
    return winner ? winner[0] : null;
  }

  private static readonly WAIVER_SCANS_BUCKET = 'waiver-scans';
  private static readonly STYLE_REFERENCES_BUCKET = 'style-references';

  // =====================================
  // SPRINT 2: WAIVERS
  // =====================================
  // GAP FIX: the real flow is print-sign-scan-upload (ServiceBookingPage.jsx),
  // not a canvas e-signature — signature_data was never a true e-signature
  // anyway (just an encrypted text blob with no file field at all). Now
  // stores the real scan in a private bucket, same backend-mediated,
  // admin-client-only pattern as payment-proof screenshots. Upserted on
  // booking_id so a rejected waiver can simply be replaced on re-upload,
  // resetting status back to pending_review — same behavior as a
  // rejected payment proof.
  async createDigitalWaiver(payload: {
    token: string;
    ownerId: string;
    bookingId: string;
    petId: string;
    waiverContent: string;
    signatureData?: string;
    scanBase64: string;
    mimeType?: string;
  }) {
    const buffer = Buffer.from(
      payload.scanBase64.replace(/^data:.*;base64,/, ''),
      'base64',
    );
    const contentType = payload.mimeType || 'image/jpeg';
    const ext = contentType.split('/')[1] || 'jpg';
    const path = `${payload.bookingId}.${ext}`;

    const adminClient = SupabaseFactory.createAdminClient();
    const { error: uploadError } = await adminClient.storage
      .from(BookingService.WAIVER_SCANS_BUCKET)
      .upload(path, buffer, { contentType, upsert: true });
    if (uploadError)
      throw new RpcException(
        `Waiver scan upload failed: ${uploadError.message}`,
      );

    // signature_data is NOT NULL at the DB level (pre-existing constraint,
    // unchanged) — the real flow now carries the scan instead, so this is
    // just a placeholder when the legacy field isn't sent.
    const securedSignature = EncryptionUtil.encrypt(
      payload.signatureData || 'See uploaded scan.',
    );

    // Explicit check-then-insert-or-update instead of PostgREST's
    // .upsert()/onConflict — this table's existing unique index doesn't
    // match how Postgres needs the ON CONFLICT target expressed, and
    // this sidesteps that entirely with no schema change needed.
    const waiverRow = {
      pet_id: payload.petId,
      owner_id: payload.ownerId,
      waiver_content: payload.waiverContent,
      signature_data: securedSignature,
      scan_path: path,
      status: 'pending_review',
      reviewed_by: null,
      reviewed_at: null,
      reject_reason: null,
      signed_at: new Date().toISOString(),
    };

    const { data: existing, error: existingError } = await adminClient
      .schema('booking')
      .from('waivers')
      .select('waiver_id')
      .eq('booking_id', payload.bookingId)
      .maybeSingle();
    if (existingError) throw new RpcException(existingError.message);

    const writeQuery = existing
      ? adminClient
          .schema('booking')
          .from('waivers')
          .update(waiverRow)
          .eq('waiver_id', existing.waiver_id)
      : adminClient
          .schema('booking')
          .from('waivers')
          .insert({ ...waiverRow, booking_id: payload.bookingId });

    const { data, error } = await writeQuery.select().single();

    if (error) {
      console.error('🔥 Waiver Database Error:', error.message);
      throw new RpcException(error.message);
    }

    return {
      success: true,
      statusCode: 201,
      message: 'Waiver submitted for Front Desk/Manager review.',
      waiver: data,
    };
  }

  // GAP FIX: ServiceBookingPage.jsx's style-reference photo/notes
  // (saveStyleReference) used to go straight to localStorage
  // (groomingStore.js) and never reach the groomer at all. Same
  // backend-mediated Storage pattern as createDigitalWaiver above, with no
  // FK to booking.bookings (this project's standing no-FK convention) and
  // check-then-insert-or-update keyed by booking_id so re-submitting from
  // the same booking replaces the previous photo/notes instead of
  // duplicating a row. Unlike a waiver scan, the photo is optional — a
  // groomer may only need the text notes.
  async submitStyleReference(payload: {
    ownerId: string;
    bookingId: string;
    petId: string;
    notes?: string;
    imageBase64?: string;
    mimeType?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    let imagePath: string | null = null;

    if (payload.imageBase64) {
      const buffer = Buffer.from(
        payload.imageBase64.replace(/^data:.*;base64,/, ''),
        'base64',
      );
      const contentType = payload.mimeType || 'image/jpeg';
      const ext = contentType.split('/')[1] || 'jpg';
      imagePath = `${payload.bookingId}.${ext}`;

      const { error: uploadError } = await adminClient.storage
        .from(BookingService.STYLE_REFERENCES_BUCKET)
        .upload(imagePath, buffer, { contentType, upsert: true });
      if (uploadError)
        throw new RpcException(
          `Style reference photo upload failed: ${uploadError.message}`,
        );
    }

    const styleReferenceRow: Record<string, unknown> = {
      pet_id: payload.petId,
      owner_id: payload.ownerId,
      notes: payload.notes || null,
      updated_at: new Date().toISOString(),
    };
    // Only overwrite image_path when a new photo was actually sent — a
    // notes-only re-submit shouldn't wipe out a previously uploaded photo.
    if (imagePath) styleReferenceRow.image_path = imagePath;

    const { data: existing, error: existingError } = await adminClient
      .schema('booking')
      .from('style_references')
      .select('reference_id')
      .eq('booking_id', payload.bookingId)
      .maybeSingle();
    if (existingError) throw new RpcException(existingError.message);

    const writeQuery = existing
      ? adminClient
          .schema('booking')
          .from('style_references')
          .update(styleReferenceRow)
          .eq('reference_id', existing.reference_id)
      : adminClient
          .schema('booking')
          .from('style_references')
          .insert({ ...styleReferenceRow, booking_id: payload.bookingId });

    const { data, error } = await writeQuery.select().single();
    if (error) throw new RpcException(error.message);

    return {
      success: true,
      statusCode: 201,
      message: 'Style reference saved.',
      style_reference: data,
    };
  }

  // Staff-only (gated in the controller). Signed URLs for the scan so the
  // review UI can actually display the image without a second round trip.
  async listWaivers(payload: {
    status?: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
    );

    let query = adminClient
      .schema('booking')
      .from('waivers')
      .select('*', { count: 'exact' });
    if (payload.status) query = query.eq('status', payload.status);
    const { data, error, count } = await rangeOrEmpty(
      query.order('created_at', { ascending: false }).range(from, to),
    );
    if (error) throw new RpcException(error.message);

    const signedUrlByPath = await createSignedUrlMap(
      adminClient.storage,
      BookingService.WAIVER_SCANS_BUCKET,
      (data || []).map((row: any) => row.scan_path),
      600,
    );
    const enriched = (data || []).map((row: any) => ({
      ...row,
      scan_url: row.scan_path
        ? signedUrlByPath.get(row.scan_path) || null
        : null,
    }));

    return {
      success: true,
      data: enriched,
      pagination: {
        page,
        page_size: pageSize,
        total: count || 0,
        total_pages: Math.max(1, Math.ceil((count || 0) / Number(pageSize))),
      },
    };
  }

  // Admin client throughout (same reasoning as payment-proof review): the
  // caller's staff role is already verified upstream by RolesGuard, and
  // the state check (pending_review only) happens explicitly here rather
  // than being leaned on RLS to also enforce.
  async reviewWaiver(payload: {
    waiverId: string;
    reviewedBy: string;
    decision: 'verified' | 'rejected';
    rejectReason?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();

    const { data: waiver, error: fetchError } = await adminClient
      .schema('booking')
      .from('waivers')
      .select('waiver_id, status')
      .eq('waiver_id', payload.waiverId)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!waiver)
      throw new RpcException({ statusCode: 404, message: 'Waiver not found.' });
    if (waiver.status !== 'pending_review') {
      throw new RpcException({
        statusCode: 409,
        message: `This waiver was already "${waiver.status}" — it can't be reviewed again.`,
      });
    }
    if (payload.decision === 'rejected' && !payload.rejectReason?.trim()) {
      throw new RpcException({
        statusCode: 400,
        message: 'reject_reason is required when rejecting a waiver.',
      });
    }

    const { data, error } = await adminClient
      .schema('booking')
      .from('waivers')
      .update({
        status: payload.decision,
        reviewed_by: payload.reviewedBy,
        reviewed_at: new Date().toISOString(),
        reject_reason:
          payload.decision === 'rejected' ? payload.rejectReason : null,
      })
      .eq('waiver_id', payload.waiverId)
      .select()
      .single();
    if (error) throw new RpcException(error.message);

    return {
      success: true,
      data,
      message:
        payload.decision === 'verified'
          ? 'Waiver verified.'
          : 'Waiver rejected.',
    };
  }

  // =====================================
  // SPRINT 3: BOOKING MANAGEMENT
  // =====================================

  // ✅ NEW: Translates Candice's "Query 1: Slot Availability Check" into backend code
  // Business hours confirmed by Aeus: 9am-6pm, 1-hour slots (last slot 17:00 so
  // a service has room to run before close). Update this list if hours change.
  //
  // GAP FIX: this never knew about Front Desk/Manager's blocked days/slots —
  // that lived entirely in the FE's local-only availabilityStore, never
  // synced, so a different customer/device could still see and book a
  // "closed" slot. Single source of truth now: same table
  // BookingAvailabilityPage.jsx's new write endpoints below write to.
  async checkSlotAvailability(payload: {
    token: string;
    date: string;
    serviceType: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const BUSINESS_HOUR_SLOTS = [
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
      '17:00',
    ];
    const serviceTypeId =
      BookingService.SERVICE_TYPE_IDS[payload.serviceType] || 1;

    // GAP FIX: companion to expireStaleBookingForSlot in createPendingBooking
    // -- without this, a slot this check still shows as blocked (payment
    // window already passed, status still 'pending') would look taken on
    // the calendar even though a new booking attempt would actually
    // succeed. Scoped to this date+service_type only, not a table sweep.
    await this.expireStaleBookingsForDate(serviceTypeId, payload.date);

    const [{ data, error }, { data: blocks, error: blocksError }] =
      await Promise.all([
        client
          .schema('booking')
          .from('bookings')
          .select('appointment_time')
          .eq('booking_date', payload.date)
          .eq('service_type_id', serviceTypeId)
          .in('status', ['pending', 'confirmed', 'in_progress']), // Blocks active conflicting bookings
        client
          .schema('booking')
          .from('availability_blocks')
          .select('service_type_id, time_slot, reason')
          .eq('block_date', payload.date)
          .or(`service_type_id.is.null,service_type_id.eq.${serviceTypeId}`),
      ]);

    if (error) throw new RpcException(error.message);
    if (blocksError) throw new RpcException(blocksError.message);

    const wholeDayClosure = (blocks || []).find((b: any) => !b.time_slot);
    if (wholeDayClosure) {
      return {
        success: true,
        date: payload.date,
        service_type: payload.serviceType,
        available_slots: [],
        closed: true,
        closure_reason: wholeDayClosure.reason || null,
      };
    }

    const bookedTimes = new Set(
      (data || []).map((row: any) => String(row.appointment_time).slice(0, 5)),
    );
    const blockedTimes = new Set(
      (blocks || []).map((b: any) => b.time_slot).filter(Boolean),
    );
    const availableSlots = BUSINESS_HOUR_SLOTS.filter(
      (slot) => !bookedTimes.has(slot) && !blockedTimes.has(slot),
    );

    return {
      success: true,
      date: payload.date,
      service_type: payload.serviceType,
      available_slots: availableSlots,
      closed: false,
      closure_reason: null,
    };
  }

  // Staff-only (gated in the controller) — Front Desk/Manager, matching
  // BookingAvailabilityPage.jsx's own stated audience exactly. Purely
  // additive: never touches an already-confirmed booking in the blocked
  // slot/day, matching that page's existing "Booked" vs "Blocked" grid
  // distinction.
  async createAvailabilityBlock(payload: {
    createdBy: string;
    date: string;
    service?: string;
    time?: string;
    reason?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const serviceTypeId = payload.service
      ? BookingService.SERVICE_TYPE_IDS[payload.service] || null
      : null;

    const { data, error } = await adminClient
      .schema('booking')
      .from('availability_blocks')
      .insert({
        block_date: payload.date,
        service_type_id: serviceTypeId,
        time_slot: payload.time || null,
        reason: payload.reason || null,
        created_by: payload.createdBy,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);

    return {
      success: true,
      data,
      message: payload.time ? 'Time slot blocked.' : 'Day closed.',
    };
  }

  async removeAvailabilityBlock(payload: { blockId: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('booking')
      .from('availability_blocks')
      .delete()
      .eq('block_id', payload.blockId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({ statusCode: 404, message: 'Block not found.' });

    return {
      success: true,
      message: data.time_slot ? 'Time slot reopened.' : 'Day reopened.',
    };
  }

  // Staff-only listing (gated in the controller) — powers
  // BookingAvailabilityPage.jsx's grid + upcoming-closures list in one
  // call; small dataset, filtered client-side by date/service same as
  // every other small staff-wide listing in this codebase.
  async listAvailabilityBlocks() {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('booking')
      .from('availability_blocks')
      .select('*')
      .order('block_date', { ascending: true });
    if (error) throw new RpcException(error.message);

    return { success: true, data: data || [] };
  }

  // GAP FIX: Gateway route already existed but the microservice never had a
  // handler for this cmd. Kennel data lives in core.kennels (same table the
  // QR Tracking service already reads/writes for check-in and kennel scans).
  async checkKennelAvailability(payload: { token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data, error } = await client
      .schema('core')
      .from('kennels')
      .select('animal_type, status');

    if (error) throw new RpcException(error.message);

    const rows = data || [];
    const totalKennels = rows.length;
    const occupiedCount = rows.filter(
      (k: any) => k.status === 'occupied',
    ).length;
    const availableCount = rows.filter(
      (k: any) => k.status === 'available',
    ).length;

    const breakdown: { [type: string]: { total: number; available: number } } =
      {};
    for (const row of rows) {
      const type = row.animal_type ? `${row.animal_type}s` : 'unknown';
      breakdown[type] ??= { total: 0, available: 0 };
      breakdown[type].total += 1;
      if (row.status === 'available') breakdown[type].available += 1;
    }

    return {
      total_kennels: totalKennels,
      occupied_count: occupiedCount,
      available_count: availableCount,
      breakdown,
    };
  }

  // GAP FIX: companion to the server-side pricing move above — any caller
  // (the real frontend, the Agent Layer, anyone else) needs a way to
  // discover the real size/type_option/add_on_keys values and their
  // prices without hardcoding its own copy, same reasoning that made
  // total_price server-computed in the first place.
  // GAP FIX: add_ons used to be one flat ADDON_PRICES map -- a caller
  // looking up add_ons.medication always got boarding's null, with no way
  // to learn vet_consultations' real ₱300 override (only existed privately
  // inside computeBookingPrice). Confirmed live by the FE AI dev after
  // wiring ServiceBookingPage.jsx to this endpoint -- they held a
  // hardcoded ₱300 exception for vet medication pending this fix. Now
  // nested per service_type, same shape pricing_table already uses, so
  // each service type's add_ons are unambiguous on their own.
  getPricingCatalog() {
    return {
      success: true,
      data: {
        grooming: {
          sizes: GROOMING_SIZES,
          type_options: GROOMING_TYPES,
          pricing_table: GROOMING_PRICING,
          add_ons: addOnsForKeys(GROOMING_ADDON_KEYS),
        },
        boarding: {
          sizes: GROOMING_SIZES,
          type_options: HOTEL_STAY_TYPES,
          pricing_table: HOTEL_PRICING,
          add_ons: addOnsForKeys(BOARDING_ADDON_KEYS),
        },
        training: { training_types: TRAINING_PRICING },
        daycare: {
          base_price: DAYCARE_BASE_PRICE,
          add_ons: addOnsForKeys(DAYCARE_ADDON_KEYS),
        },
        vet_consultations: {
          add_ons: addOnsForKeys(VET_ADDON_KEYS, {
            medication: VET_MEDICATION_PRICE,
          }),
        },
        // Deprecated: flat, pre-disambiguation shape -- kept only so an
        // existing caller reading add_ons.<key> directly (anything except
        // "medication") doesn't break outright while it migrates to the
        // per-service-type add_ons above. Never trust add_ons.medication
        // from here -- it's ambiguous by construction, same bug this fix
        // closes everywhere else.
        add_ons: ADDON_PRICES,
      },
    };
  }

  // Extracted from createPendingBooking (SonarQube S3776, Cognitive
  // Complexity) -- mutates `pricing` by reference, same as when this lived
  // inline, so the caller's own `pricing.total_price` still ends up priced
  // for an essentials booking exactly as before.
  private static priceEssentialsBooking(
    serviceType: string,
    clientTotalPrice: unknown,
    pricing: { total_price: number },
  ): void {
    if (serviceType !== 'essentials') return;
    const essentialsPrice = Number(clientTotalPrice);
    if (
      !clientTotalPrice ||
      Number.isNaN(essentialsPrice) ||
      essentialsPrice <= 0
    ) {
      throw new RpcException({
        statusCode: 400,
        message:
          'total_price (a positive number) is required for an essentials booking — it has no fixed pricing catalog.',
      });
    }
    pricing.total_price = essentialsPrice;
  }

  // Extracted from createPendingBooking (SonarQube S3776, Cognitive
  // Complexity) -- same three checks, same order, same messages.
  private static validateRequiredSelections(
    serviceType: string,
    trainingType: unknown,
    size: unknown,
    typeOption: unknown,
    addOnKeys: unknown[] | undefined,
  ): void {
    if (serviceType === 'training' && !trainingType) {
      throw new RpcException({
        statusCode: 400,
        message:
          'training_type is required for a training booking (one of: basic, advanced, bundle).',
      });
    }
    if (
      (serviceType === 'grooming' || serviceType === 'boarding') &&
      (!size || !typeOption)
    ) {
      throw new RpcException({
        statusCode: 400,
        message:
          'size and type_option are both required for a grooming or boarding booking.',
      });
    }
    if (
      serviceType === 'vet_consultations' &&
      (!addOnKeys || addOnKeys.length === 0)
    ) {
      throw new RpcException({
        statusCode: 400,
        message:
          'At least one add_on_keys entry is required for a vet consultation booking.',
      });
    }
  }

  // GAP FIX: neither createPendingBooking nor rescheduleBooking ever
  // checked the submitted date/time against "now" -- a slot earlier today
  // (or any past date) could be booked successfully. ServiceBookingPage.jsx
  // only blocks this client-side (today's slots, via its own parseSlotTime),
  // which a direct API call -- including the AI Agent Layer's submit_booking
  // tool, which "has no frontend" per this file's own pricing comment --
  // bypasses entirely. Accepts both the FE's "h:mm AM/PM" slot label and a
  // plain 24-hour "HH:MM"/"HH:MM:SS" string (what's actually stored in
  // appointment_time, confirmed live), since a non-FE caller has no reason
  // to use the FE's display format. Returns null (never throws) on a time
  // string this doesn't recognize -- failing open here, not closed, so a
  // caller sending some other valid format isn't newly blocked by a format
  // this check simply didn't anticipate.
  //
  // GAP FIX on the above (found live, via a direct test against the real
  // running container): building `new Date(\`${date}T${hh}:${mm}:00\`)` with
  // no timezone suffix parses in whatever local timezone the JS engine
  // itself is running in -- the container's, which defaults to UTC, not
  // Asia/Manila where this business actually operates (same fact
  // getMyBookings' own todayManila comment already documents). That 8-hour
  // gap meant a slot hours in the past, Manila-wall-clock, still read as
  // "in the future" to a UTC container and sailed through uncaught.
  // Fixed the same way todayManila already does: parse as if the wall-clock
  // value were UTC, then shift by the fixed 8-hour offset to get the real
  // UTC instant it actually corresponds to in Manila.
  private static readonly MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

  private static parseBookingDateTime(
    date: unknown,
    time: unknown,
  ): Date | null {
    if (typeof date !== 'string' || typeof time !== 'string') return null;

    let hh: string | undefined;
    let mm: string | undefined;

    const ampm = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time);
    if (ampm) {
      const [, hoursStr, minutes, meridiem] = ampm;
      if (!hoursStr || !minutes || !meridiem) return null;
      let hours = Number.parseInt(hoursStr, 10);
      if (meridiem.toUpperCase() === 'PM' && hours !== 12) hours += 12;
      if (meridiem.toUpperCase() === 'AM' && hours === 12) hours = 0;
      hh = String(hours).padStart(2, '0');
      mm = minutes;
    } else {
      const hhmmMatch = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time);
      if (!hhmmMatch) return null;
      const [, hours, minutes] = hhmmMatch;
      if (!hours || !minutes) return null;
      hh = hours.padStart(2, '0');
      mm = minutes;
    }

    const utcMillis = Date.parse(`${date}T${hh}:${mm}:00Z`);
    if (Number.isNaN(utcMillis)) return null;
    return new Date(utcMillis - BookingService.MANILA_OFFSET_MS);
  }

  // Shared by createPendingBooking and rescheduleBooking -- same gap, same
  // fix, same message.
  private static rejectIfPast(date: unknown, time: unknown): void {
    const slotDateTime = BookingService.parseBookingDateTime(date, time);
    if (slotDateTime && slotDateTime.getTime() < Date.now()) {
      throw new RpcException({
        statusCode: 400,
        message:
          'This date and time has already passed. Please choose a future slot.',
      });
    }
  }

  async createPendingBooking(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);

    // 1. Destructure the mismatched fields out of the frontend payload
    const {
      token,
      ownerId,
      service_type,
      time_slot,
      size,
      type_option,
      hourly_duration,
      training_type,
      add_on_keys,
      total_price: clientTotalPrice,
      ...bookingData
    } = payload;

    // GAP FIX: total_price used to be trusted from the client, computed by
    // ServiceBookingPage.jsx's own hardcoded pricing config — any caller
    // without that exact frontend (confirmed live: the Capstone-AI Agent
    // Layer has no frontend and no pricing config of its own) had no way
    // to submit a priced booking at all. Pricing now lives in exactly one
    // place (booking-pricing.ts, a verified 1:1 port of the frontend's own
    // config) and the backend computes it itself — a client-sent
    // total_price is now ignored for every catalog-priced type, never
    // trusted, same posture as amount_due_now already had.
    const pricing = computeBookingPrice({
      serviceType: service_type,
      size,
      typeOption: type_option,
      hourlyDuration: hourly_duration,
      trainingType: training_type,
      addOnKeys: add_on_keys,
    });

    // GAP FIX (found live, not a stale-test issue): 'essentials' was never
    // part of the frontend's pricing config in the first place — confirmed
    // live via DB query, 0 real (non-test) accounts have ever used it, and
    // ServiceBookingPage.jsx's serviceConfig has no entry for it at all. It
    // genuinely has no catalog to compute from, so computeBookingPrice
    // correctly returns 0 for it — which the DB's own
    // bookings_total_price_check constraint (total_price must be > 0)
    // then rejects. Unlike the 5 real catalog-priced types, this one
    // still accepts an explicit client-sent total_price — it was always
    // a manually-priced/miscellaneous booking type, not a gap this
    // migration is meant to close.
    BookingService.priceEssentialsBooking(
      service_type,
      clientTotalPrice,
      pricing,
    );

    // Same required-selection rules ServiceBookingPage.jsx's own
    // `pricingComplete` already enforces client-side, now also enforced
    // here so a caller without that frontend can't submit an incomplete,
    // ambiguously-priced booking either.
    BookingService.validateRequiredSelections(
      service_type,
      training_type,
      size,
      type_option,
      add_on_keys,
    );

    // GAP FIX: a booking may only be made for a pet registered to the caller.
    // Previously any authenticated caller could submit a booking against any
    // pet_id (confirmed by repro: owner B booked owner A's pet, success: true).
    // Checked with the caller's own client, so an unowned pet simply isn't
    // visible and returns null here.
    const { data: ownedPet, error: ownershipError } = await client
      .schema('core')
      .from('pets')
      .select('pet_id, owner_id')
      .eq('pet_id', bookingData.pet_id)
      .maybeSingle();
    if (ownershipError) throw new RpcException(ownershipError.message);
    if (!ownedPet || ownedPet.owner_id !== ownerId) {
      throw new RpcException({
        statusCode: 403,
        message: 'You can only book a pet that is registered to your account.',
      });
    }

    BookingService.rejectIfPast(bookingData.booking_date, time_slot);

    // 2. Map frontend strings to Candice's database integer IDs
    const serviceTypeMap: { [key: string]: number } = {
      grooming: 1,
      boarding: 2,
      daycare: 3,
      training: 4,
      vet_consultations: 5,
      essentials: 6,
    };

    // 3. Insert using Candice's exact column names and strictly lowercase status
    const resolvedServiceTypeId = serviceTypeMap[service_type] || 1; // Maps string to INT

    // Admin client created here (not after the insert, where it used to be
    // declared) specifically so expireStaleBookingForSlot can run first --
    // a stale, unpaid, expired-in-all-but-name pending booking for this
    // exact slot must be flipped to 'expired' before the unique-slot check
    // below runs, or a genuinely new customer would still hit the same
    // false 409 the partial-index fix above was meant to close.
    const adminClient = SupabaseFactory.createAdminClient();
    const dispossessedRows = await this.expireStaleBookingForSlot(
      adminClient,
      resolvedServiceTypeId,
      bookingData.booking_date,
      time_slot,
    );

    // GAP FIX: every booking now collects a fixed reservation fee
    // upfront, same amount every time — set here, server-side, never
    // trusted from the client (bookingData's total_price is still
    // client-provided since the backend has no pricing-table mirror
    // yet, but this specific amount is a fixed business rule, not
    // something that varies per booking).
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .insert({
        owner_id: ownerId,
        status: 'pending', // DB constraint requires lowercase
        service_type_id: resolvedServiceTypeId,
        appointment_time: time_slot, // Maps 'time_slot' to 'appointment_time'
        // New: 15-minute payment-proof-upload window (see
        // expireStaleBookingForSlot/checkBookingForProofUpload).
        payment_deadline: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        ...bookingData,
        // GAP FIX: these 5 were destructured out above only to compute
        // pricing, then silently discarded -- no booking's actual
        // selections (size/type_option/training_type/hourly_duration/
        // add_on_keys) were ever recoverable after creation. Confirmed via
        // schema check: no junction table exists either, so this was a
        // total, permanent data loss, not just an unexposed field. Now
        // persisted -- real callers (ServiceBookingPage.jsx, the AI agent
        // layer's submit_booking tool) already send all 5 today, so this
        // is pure backend catch-up, not a new contract for either caller.
        size: size ?? null,
        type_option: type_option ?? null,
        training_type: training_type ?? null,
        hourly_duration: hourly_duration ?? null,
        add_on_keys: add_on_keys ?? null,
        // Spread after bookingData so these fixed/computed values always
        // win, even if a stray client-sent field somehow collided with them.
        amount_due_now: BookingService.RESERVATION_FEE,
        total_price: pricing.total_price,
      })
      .select()
      .single();

    // GAP FIX: unique_booking_slot violations were previously masked as a
    // generic 500 (bare RpcException strings fall through the exception
    // filter's "unexpected error" branch). A double-booking attempt is
    // expected, recoverable user input, not an internal failure — surface
    // it as a real 409 with a real message. Every other DB error still
    // falls through unchanged, still masked, exactly as before.
    if (error) {
      if (
        error.code === '23505' &&
        error.message?.includes('unique_booking_slot')
      ) {
        throw new RpcException({
          statusCode: 409,
          message:
            'This time slot is already booked. Please choose another time.',
        });
      }
      throw new RpcException(error.message);
    }

    // GAP FIX, 2026-12-01: the new booking above just successfully claimed
    // this exact slot -- any owner expireStaleBookingForSlot dispossessed
    // moments ago (right above) definitely lost it now, not "might still be
    // free". That's a more serious, different notification than the generic
    // "released" one (see notifyExpiredBookings), since it actively
    // overrides whatever their earlier confirmation email told them.
    await this.notifyDispossessedBookings(dispossessedRows);

    // GAP FIX: auto-balanced staff assignment — tracking/display only, does
    // NOT gate who can confirm (Front Desk/BO only, unchanged). Uses the
    // admin client: resolving load across ALL staff and writing an
    // assignment is a system-internal operation, not something the
    // submitting Pet Owner's own session has (or should have) RLS rights
    // to do. Never blocks booking creation — a failed/null assignment just
    // leaves assigned_staff_id null, same as if this feature didn't exist.
    // (adminClient already created above, before expireStaleBookingForSlot.)
    const assignedStaffId = await this.assignBalancedStaff(
      adminClient,
      resolvedServiceTypeId,
      data.booking_date,
    );
    if (assignedStaffId) {
      await adminClient
        .schema('booking')
        .from('bookings')
        .update({ assigned_staff_id: assignedStaffId })
        .eq('booking_id', data.booking_id);
    }

    // GAP FIX: soft inventory warning — never blocks the booking, only flags
    // it when the service type is mapped (via inventory.service_type_supplies)
    // to an item whose projected capacity is already exceeded by demand.
    // Unmapped service types (no mapping defined yet) pass through untouched.
    const inventoryWarning = await this.checkServiceSupplyCapacity(
      resolvedServiceTypeId,
    );

    // GAP FIX, 2026-12-01: no email ever told the Pet Owner they had a
    // 15-minute window to upload payment proof or lose the slot -- the
    // countdown only ever showed up if they happened to be looking at the
    // app. No link (per decision): just the booking ID and where to go, so
    // it still works if this address is a placeholder/typo'd inbox and
    // matches how the other two new emails in this flow are written too.
    await this.sendOwnerEmail(
      data.owner_id,
      'Action Needed: Upload Your Payment Proof',
      `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e0e0e0; padding: 20px; border-radius: 10px;">
          <h2 style="color: #2c3e50; border-bottom: 2px solid #f1c40f; padding-bottom: 10px;">Your Reservation is Held -- For Now 🐾</h2>
          <p>Hi there,</p>
          <p>We've received your booking request. Your appointment slot is being held, but it will only stay reserved for <strong>15 minutes</strong> unless we receive your payment proof.</p>
          <div style="background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
            <p style="margin: 5px 0;"><strong>Booking Reference ID:</strong> ${data.booking_id}</p>
            <p style="margin: 5px 0;"><strong>Appointment Date:</strong> ${data.booking_date}</p>
          </div>
          <p>To keep this reservation: log in to your account, go to your Booked Services, find the booking with the reference ID above, and upload your payment proof there.</p>
          <p>If we don't receive it in time, this slot will be released and may be taken by someone else.</p>
          <hr style="border: none; border-top: 1px solid #e0e0e0; margin-top: 20px;" />
          <p style="font-size: 12px; color: #7f8c8d; text-align: center;">Pawsitive Pet Hotel, Inc. • Automated System Notification</p>
        </div>
      `,
      'Payment-proof reminder',
    );

    // Return formatted data matching Maxene's API contract
    return {
      success: true,
      booking_id: data.booking_id,
      // GAP FIX: was hardcoded 'Pending' (capitalized) -- every other
      // endpoint (getMyBookings/getBookingList, and the DB itself) uses
      // lowercase status values. Confirmed no FE caller matches on this
      // exact string (ServiceBookingPage.jsx only reads success/booking_id/
      // unpriced_addons/message), so this is a safe consistency fix, not a
      // contract break.
      status: 'pending',
      // GAP FIX: this response never carried payment_deadline at all, so the
      // FE's planned 15-minute countdown/expired banner (see getMyBookings'
      // own "countdown/expired-state banner" comment) had no way to start
      // timing immediately after booking creation without an extra
      // GET /booking/my-bookings round-trip. data.payment_deadline is the
      // same column getMyBookings/getBookingList already read back out.
      payment_deadline: data.payment_deadline,
      message: 'Booking request submitted.',
      total_price: pricing.total_price,
      // GAP FIX: surfaces any selected add-on that has no fixed price
      // (e.g. detangle_extreme, dye_creative) so the caller knows those
      // weren't actually priced into total_price and still need a staff
      // follow-up — same "consult staff" convention the frontend's own
      // config already uses, not a new rule.
      ...(pricing.unpriced_addons.length > 0
        ? { unpriced_addons: pricing.unpriced_addons }
        : {}),
      ...(inventoryWarning ? { inventory_warning: inventoryWarning } : {}),
    };
  }

  // Uses the admin client, not the caller's session: this is a system-internal
  // read (checking business-wide capacity), not a user-privileged action, and
  // service_type_supplies' RLS restricts SELECT to Business Owners only — a
  // Pet Owner or Front Desk client submitting a booking would see zero rows.
  private async checkServiceSupplyCapacity(serviceTypeId: number) {
    const adminClient = SupabaseFactory.createAdminClient();

    const { data: mappings } = await adminClient
      .schema('inventory')
      .from('service_type_supplies')
      .select('item_id, uses_per_item')
      .eq('service_type_id', serviceTypeId);

    if (!mappings || mappings.length === 0) return null;

    const itemIds = [...new Set(mappings.map((m: any) => m.item_id))];
    const { data: items } = await adminClient
      .schema('inventory')
      .from('inventory')
      .select('item_id, name, stock_quantity')
      .in('item_id', itemIds);
    const itemsMap = new Map((items || []).map((i: any) => [i.item_id, i]));

    const { count: demandCount } = await adminClient
      .schema('booking')
      .from('bookings')
      .select('booking_id', { count: 'exact', head: true })
      .eq('service_type_id', serviceTypeId)
      .in('status', ['pending', 'confirmed']);

    const warnings: { item_id: string; item_name: string; message: string }[] =
      [];
    for (const m of mappings as any[]) {
      const item = itemsMap.get(m.item_id);
      if (!item || !m.uses_per_item) continue;
      const capacity = item.stock_quantity * m.uses_per_item;
      if ((demandCount || 0) > capacity) {
        warnings.push({
          item_id: item.item_id,
          item_name: item.name,
          message: `Upcoming demand (${demandCount} bookings) now exceeds projected capacity (${capacity}) for "${item.name}". Consider restocking soon.`,
        });
      }
    }

    return warnings.length > 0 ? warnings : null;
  }

  // ✅ ENHANCED: Matches Candice's "Query 2: Daily Calendar View" (Added ascending order)
  // GAP FIX: paginated, page 1/20 by default — total_bookings now reflects
  // the grand total across all pages (matches pagination.total), and
  // "bookings" keeps its existing field name rather than renaming to "data".
  // GAP FIX: no maxPageSize cap here at all (unlike getMyBookings' own 500
  // cap below) -- confirmed live by the AI-layer dev: resolveNames fires
  // up to 5 separate chunked .in() lookups (pets/owners/staff/service_
  // requests/waivers), each chunked at 150 ids, so an uncapped page_size
  // scales into 40-60+ concurrent round-trips to Supabase for one
  // request -- 20+ second waits and intermittent 500s at page_size >=
  // 1000 against the real, 3400+-row table. Same cap as getMyBookings,
  // for the same reason.
  // GAP FIX, 2026-12-01: fromDate/toDate let a caller scope this to the
  // date range it actually needs (inclusive both ends) instead of always
  // paging through the entire table -- Client Bookings' own date filter
  // used to only apply client-side AFTER a full, unfiltered fetch, which is
  // the real cause of its ~81s load on the real 7,700+-row table. Both
  // optional/additive: omitted, behavior is byte-identical to before.
  async getBookingList(
    token: string,
    date?: string,
    page?: string | number,
    pageSize?: string | number,
    fromDate?: string,
    toDate?: string,
  ) {
    const client = SupabaseFactory.createUserClient(token);
    const {
      page: p,
      pageSize: ps,
      from,
      to,
    } = parsePagination(page, pageSize, 500);

    let query = client
      .schema('booking')
      .from('bookings')
      .select('*', { count: 'exact' });
    if (date) query = query.eq('booking_date', date);
    if (fromDate) query = query.gte('booking_date', fromDate);
    if (toDate) query = query.lte('booking_date', toDate);

    // Added to fulfill Candice's "ORDER BY appointment_time ASC" requirement.
    // booking_id is a unique tiebreaker: appointment_time alone ties on
    // same-time bookings, and the DB may reorder ties between page requests
    // (live-confirmed: 1,407 reported, 1,300 unique IDs across pages).
    query = query
      .order('appointment_time', { ascending: true })
      .order('booking_id', { ascending: true })
      .range(from, to);

    const { data, error, count } = await rangeOrEmpty(query);
    if (error) throw new RpcException(error.message);

    const enriched = await this.resolveNames(client, data || [], {
      owners: true,
    });

    return {
      success: true,
      total_bookings: count || 0,
      bookings: enriched,
      pagination: {
        page: p,
        page_size: ps,
        total: count || 0,
        total_pages: Math.max(1, Math.ceil((count || 0) / ps)),
      },
    };
  }

  // GAP FIX: Generate Reports (SummaryReportsPage.jsx) used to compute every
  // one of these numbers client-side from whatever bookings happened to
  // already be in the FE's own state -- its own independent aggregation,
  // never verified against the database, exactly the kind of thing that
  // silently drifts wrong. This is the real, authoritative computation;
  // the gateway's /reports/summary combines this with the other services'
  // own pieces into one response. Status derivation (Cancelled/In Progress/
  // Completed/Confirmed/Expired/Pending) matches FrontdeskBookingsPage.jsx's
  // own deriveStatus exactly -- same business rule, just computed here
  // instead of trusted from a client that fetched it from this same table.
  // GAP FIX (found live, this same migration): a plain .select() with no
  // .range() silently caps at Supabase/PostgREST's own default row limit --
  // confirmed live, "all time" returned exactly 5000 total_bookings against
  // a real table with 7,265+ rows. Every other list endpoint in this
  // codebase paginates explicitly for exactly this reason; this report
  // query needs every matching row for an accurate count/sum, not a
  // bounded page, so it pages through all of them instead.
  private async fetchAllPages(
    makeQuery: () => any,
    pageSize = 1000,
  ): Promise<any[]> {
    const rows: any[] = [];
    let page = 0;
    for (;;) {
      const { data, error } = await rangeOrEmpty(
        makeQuery().range(
          page * pageSize,
          page * pageSize + pageSize - 1,
        ),
      );
      if (error) throw new RpcException(error.message);
      rows.push(...(data || []));
      if (!data || data.length < pageSize) break;
      page += 1;
    }
    return rows;
  }

  async getReportsBookingsSummary(payload: {
    token: string;
    from: string;
    to: string;
    period: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const periodRows = await this.fetchAllPages(() =>
      client
        .schema('booking')
        .from('bookings')
        .select(
          'booking_id, booking_date, status, service_type_id, discount_status, discount_amount, discount_reviewed_at',
        )
        .gte('booking_date', payload.from)
        .lte('booking_date', payload.to),
    );

    const bookingIds = (periodRows || []).map((b: any) => b.booking_id);
    const requestsRows = await this.fetchChunked(
      () =>
        client.schema('qr_tracking').from('service_requests'),
      'booking_id',
      bookingIds,
      'booking_id, status',
    );
    const requestStatusByBooking = new Map(
      requestsRows.map((r: any) => [r.booking_id, r.status]),
    );

    const deriveStatus = (b: any): string => {
      const requestStatus = requestStatusByBooking.get(b.booking_id);
      if (b.status === 'cancelled') return 'Cancelled';
      if (['checked_in', 'under_care'].includes(requestStatus))
        return 'In Progress';
      if (['completed', 'closed', 'checked_out'].includes(requestStatus))
        return 'Completed';
      if (b.status === 'confirmed') return 'Confirmed';
      if (b.status === 'expired') return 'Expired';
      return 'Pending';
    };

    const byStatus: Record<string, number> = {};
    const byServiceType: Record<string, number> = {};
    for (const b of periodRows || []) {
      const status = deriveStatus(b);
      byStatus[status] = (byStatus[status] || 0) + 1;
      const serviceName =
        BookingService.SERVICE_TYPE_NAMES[b.service_type_id] ||
        String(b.service_type_id);
      byServiceType[serviceName] = (byServiceType[serviceName] || 0) + 1;
    }
    const total = (periodRows || []).length;
    const completionRate = total
      ? Math.round(((byStatus.Completed || 0) / total) * 100)
      : 0;
    const cancelRate = total
      ? Math.round(((byStatus.Cancelled || 0) / total) * 100)
      : 0;

    // GAP FIX: SummaryReportsPage.jsx's own bookings-over-time chart used to
    // bucket its already-local `bookings` prop by day (or by month for "All
    // Time") -- the one piece of this page's math that survived moving
    // everything else server-side. Bucketing here instead, from the same
    // periodRows already fetched above, keeps the whole page off
    // client-side computation without any extra query.
    const isAllTime = payload.period === 'all';
    const trend: Record<string, number> = {};
    for (const b of periodRows || []) {
      const key = isAllTime
        ? String(b.booking_date).slice(0, 7)
        : String(b.booking_date).slice(0, 10);
      trend[key] = (trend[key] || 0) + 1;
    }

    const approvedDiscounts = (periodRows || []).filter(
      (b: any) =>
        b.discount_status === 'approved' &&
        b.discount_reviewed_at &&
        String(b.discount_reviewed_at).slice(0, 10) >= payload.from &&
        String(b.discount_reviewed_at).slice(0, 10) <= payload.to,
    );
    const discountTotal = approvedDiscounts.reduce(
      (s: number, b: any) => s + Number(b.discount_amount || 0),
      0,
    );

    // New customers: owners whose EARLIEST-ever non-cancelled booking falls
    // in this period -- needs every historical booking up to the period
    // end, not just the period's own rows, to know who's actually new.
    // Two narrow columns across the whole table is cheap (this is an
    // internal service call, no HTTP header-size concern the way a direct
    // client .in() lookup would have).
    const allOwnerDates = await this.fetchAllPages(() =>
      client
        .schema('booking')
        .from('bookings')
        .select('owner_id, booking_date')
        .neq('status', 'cancelled')
        .lte('booking_date', payload.to),
    );

    const firstBookingByOwner = new Map<string, string>();
    for (const row of allOwnerDates || []) {
      const existing = firstBookingByOwner.get(row.owner_id);
      if (!existing || row.booking_date < existing) {
        firstBookingByOwner.set(row.owner_id, row.booking_date);
      }
    }
    const newCustomers = [...firstBookingByOwner.values()].filter(
      (d) => d >= payload.from && d <= payload.to,
    ).length;

    return {
      success: true,
      total_bookings: total,
      by_status: byStatus,
      by_service_type: byServiceType,
      completion_rate: completionRate,
      cancellation_rate: cancelRate,
      new_customers: newCustomers,
      approved_discounts_count: approvedDiscounts.length,
      discount_total: Math.round(discountTotal * 100) / 100,
      trend,
    };
  }

  // New: single-booking read, added for GET /facility/routines/:booking_id
  // (see qr-tracking.service.ts's getRoutineTaxonomy) -- every existing read
  // here was list-shaped; nothing previously exposed one booking's own
  // service_type/appointment_time/pet_id in isolation. Same RLS-only
  // scoping posture as getBookingList above -- no separate ownership check
  // needed, the caller's own token already determines what they can see.
  async getBookingDetail(payload: { token: string; bookingId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .select(
        'booking_id, pet_id, service_type_id, appointment_time, booking_date, status, size, type_option, training_type, hourly_duration, add_on_keys',
      )
      .eq('booking_id', payload.bookingId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found.',
      });

    return {
      success: true,
      data: {
        booking_id: data.booking_id,
        pet_id: data.pet_id,
        service_type:
          BookingService.SERVICE_TYPE_NAMES[data.service_type_id] ||
          String(data.service_type_id),
        appointment_time: data.appointment_time,
        booking_date: data.booking_date,
        status: data.status,
        size: data.size,
        type_option: data.type_option,
        training_type: data.training_type,
        hourly_duration: data.hourly_duration,
        add_on_keys: data.add_on_keys || [],
      },
    };
  }

  // New: batched sibling of getBookingDetail above, added for the tiered
  // photo-task notification trigger (gateway-orchestrated from
  // GET /facility/routine-completions, same cross-service pattern as
  // checkBookingForProofUpload/payments.controller.ts). qr-tracking owns
  // buildRoutineSteps and the notification tables but has none of these
  // fields itself -- no microservice-to-microservice calls, so the gateway
  // fetches this first and passes it along. Same RLS-only scoping as
  // getBookingDetail -- the caller's own token already limits this to
  // bookings they can see (Attendant/Groomer RLS scopes to their own
  // assigned bookings), no separate ownership check needed.
  async getBookingFieldsForRoutine(payload: {
    token: string;
    bookingIds: string[];
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const rows = await this.fetchChunked(
      () => client.schema('booking').from('bookings'),
      'booking_id',
      payload.bookingIds,
      'booking_id, service_type_id, type_option, add_on_keys, appointment_time, booking_date, assigned_staff_id',
    );

    return {
      success: true,
      data: rows.map((b: any) => ({
        booking_id: b.booking_id,
        service_type_id: b.service_type_id,
        service_type:
          BookingService.SERVICE_TYPE_NAMES[b.service_type_id] ||
          String(b.service_type_id),
        type_option: b.type_option,
        add_on_keys: b.add_on_keys || [],
        appointment_time: b.appointment_time,
        booking_date: b.booking_date,
        assigned_staff_id: b.assigned_staff_id,
      })),
    };
  }

  // GAP FIX: a deliberately separate, narrower lookup from
  // getBookingFieldsForRoutine above -- that one correctly uses the
  // caller's own token because ScheduleView's routine feature means "show
  // ME my own assigned bookings" (bookings.bookings' RLS restricts
  // Attendant SELECT to assigned_staff_id = auth.uid(), by design). The POS
  // scan's essential-vs-add-on check is a different access pattern: ANY
  // scanning staff member (not just the one assigned to this booking)
  // needs to know the service type to price a scan correctly -- confirmed
  // live, a real Attendant token scanning a booking they weren't assigned
  // to got zero rows back from the assignment-scoped query, silently
  // skipping the essential check. This is a system-internal pricing lookup
  // gated by the gateway's own @Roles(1, 2, 3) on POST /pos/scan, not a
  // staff-visibility feature, so it uses the admin client.
  async getBookingServiceType(payload: { bookingId: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('booking')
      .from('bookings')
      .select('service_type_id')
      .eq('booking_id', payload.bookingId)
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    return { success: true, service_type_id: data?.service_type_id ?? null };
  }

  // GAP FIX: Pet Owner's own bookings (getBookingList above is staff-only,
  // no owner_id filter). Real status values only ('pending'/'confirmed'/
  // 'cancelled') — no invented FE labels like "Upcoming"/"Checked Out".
  // Paginated, page 1/20 by default, capped at 500/page (single-owner data,
  // never the thousands-of-rows staff-wide lists other endpoints need whole).
  //
  // GAP FIX: plain `.order('booking_date', { ascending: false })` put the
  // single farthest-future booking first, not the owner's soonest upcoming
  // one — with a wide test-data date spread, the next real appointment could
  // be buried past page 1. Now split into two count-then-range queries:
  // upcoming (>= today, soonest first) before past (< today, most-recent
  // first), stitched across the page boundary — so page 1 always leads with
  // what's actually next, without fetching the owner's whole history.
  async getMyBookings(payload: {
    token: string;
    ownerId: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
      500,
    );

    const authUser = await verifySupabaseUserRpc(client);
    const ownerId = authUser.id || payload.ownerId;

    // GAP FIX: companion to expireStaleBookingForSlot -- without this, My
    // Bookings could still show "Pending" on a booking whose payment
    // window already passed, so the countdown/expired-state banner FE
    // shows here would never reflect reality until something else (a new
    // booking attempt on that same slot) happened to trigger the expiry
    // first. Scoped to this one owner's own bookings, not a table sweep.
    // GAP FIX, 2026-12-01: see expireStaleBookingForSlot -- widened to also
    // catch a confirmed-but-still-unpaid booking once its original 15-minute
    // deadline passes, so My Bookings reflects the real 'Expired' state here
    // too instead of only ever showing it for bookings that were never
    // confirmed.
    const adminClientForExpiry = SupabaseFactory.createAdminClient();
    const { data: expiredOwnRows } = await adminClientForExpiry
      .schema('booking')
      .from('bookings')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('owner_id', ownerId)
      .in('status', ['pending', 'confirmed'])
      .eq('payment_status', 'unpaid')
      .lt('payment_deadline', new Date().toISOString())
      .select('booking_id, owner_id');
    await this.notifyExpiredBookings(expiredOwnRows);

    // "Today" in Asia/Manila (UTC+8) — this business operates there regardless
    // of where the request originates.
    const todayManila = new Date(Date.now() + 8 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const { count: total, error: totalError } = await client
      .schema('booking')
      .from('bookings')
      .select('*', { count: 'exact', head: true })
      .eq('owner_id', ownerId);
    if (totalError) throw new RpcException(totalError.message);

    const { count: upcomingCount, error: upcomingCountError } = await client
      .schema('booking')
      .from('bookings')
      .select('*', { count: 'exact', head: true })
      .eq('owner_id', ownerId)
      .gte('booking_date', todayManila);
    if (upcomingCountError) throw new RpcException(upcomingCountError.message);

    let rows: any[] = [];
    const upcomingQuery = () =>
      client
        .schema('booking')
        .from('bookings')
        .select('*')
        .eq('owner_id', ownerId)
        .gte('booking_date', todayManila)
        .order('booking_date', { ascending: true })
        .order('booking_id', { ascending: true });
    const pastQuery = () =>
      client
        .schema('booking')
        .from('bookings')
        .select('*')
        .eq('owner_id', ownerId)
        .lt('booking_date', todayManila)
        .order('booking_date', { ascending: false })
        .order('booking_id', { ascending: true });

    if (to < (upcomingCount || 0)) {
      // Page lands entirely within "upcoming".
      const { data, error } = await rangeOrEmpty(
        upcomingQuery().range(from, to),
      );
      if (error) throw new RpcException(error.message);
      rows = data || [];
    } else if (from >= (upcomingCount || 0)) {
      // Page lands entirely within "past".
      const pastFrom = from - (upcomingCount || 0);
      const pastTo = to - (upcomingCount || 0);
      const { data, error } = await rangeOrEmpty(
        pastQuery().range(pastFrom, pastTo),
      );
      if (error) throw new RpcException(error.message);
      rows = data || [];
    } else {
      // Page straddles the upcoming/past boundary — take the tail of
      // upcoming and the head of past.
      const { data: upcomingTail, error: upcomingErr } = await rangeOrEmpty(
        upcomingQuery().range(from, (upcomingCount || 0) - 1),
      );
      if (upcomingErr) throw new RpcException(upcomingErr.message);
      const { data: pastHead, error: pastErr } = await rangeOrEmpty(
        pastQuery().range(0, to - (upcomingCount || 0)),
      );
      if (pastErr) throw new RpcException(pastErr.message);
      rows = [...(upcomingTail || []), ...(pastHead || [])];
    }

    // GAP FIX: the owner needs service_request_id to submit feedback
    // (POST /feedback requires it, and this is the only endpoint they can
    // read their own bookings from) — owner_name stays off, it's just
    // their own name, redundant here.
    const enriched = await this.resolveNames(client, rows, {
      owners: false,
      serviceRequest: true,
    });

    return {
      success: true,
      data: enriched,
      pagination: {
        page,
        page_size: pageSize,
        total: total || 0,
        total_pages: Math.max(1, Math.ceil((total || 0) / pageSize)),
      },
    };
  }

  // GAP FIX, 2026-12-01: shared Resend dispatch for the 3 new payment-proof
  // lifecycle emails (upload reminder on booking creation, payment
  // confirmed, slot released on expiry) -- same mechanics as
  // executeConfirmationWorkflow's own inline Resend call below (admin
  // client to resolve the real owner's email across RLS, same API-key/
  // sandbox-rejection handling), factored out so three new call sites don't
  // each re-duplicate that boilerplate. The existing confirm-email call site
  // is left untouched/un-refactored on purpose -- it's already live-verified
  // working, no reason to risk it for a cosmetic dedupe.
  private async sendOwnerEmail(
    ownerId: string,
    subject: string,
    html: string,
    logLabel: string,
  ): Promise<void> {
    // GAP FIX: CI's integration-test job runs this suite's full
    // booking/payment-proof flows against this same Resend account on
    // every push, on top of whatever local runs also share it -- confirmed
    // live (2026-12-09) this exhausts Resend's real daily sending quota.
    // CI sets DISABLE_EMAIL_SENDING=true (see deploy.yml) to skip the real
    // network call; local/dev .env never sets this, so manual/live testing
    // keeps hitting the real Resend API exactly as before.
    if (process.env.DISABLE_EMAIL_SENDING === 'true') {
      console.log(
        `📧 Email sending disabled (test environment) — skipped ${logLabel} email.`,
      );
      return;
    }
    try {
      const { Resend } = require('resend');
      const apiKey = process.env.RESEND_API_KEY;
      const adminClient = SupabaseFactory.createAdminClient();
      const { data: owner } = await adminClient
        .schema('core')
        .from('users')
        .select('email')
        .eq('user_id', ownerId)
        .maybeSingle();
      const recipientEmail = owner?.email || process.env.TEST_RECEIVER_EMAIL;

      if (!apiKey || apiKey.startsWith('re_your_actual')) {
        console.warn(
          `⚠️ Resend API Key is missing or unconfigured -- skipped ${logLabel} email.`,
        );
        return;
      }
      const resend = new Resend(apiKey);
      const sendResult = await resend.emails.send({
        from: 'Pawsitive Pet Hotel <noreply@mail.pawsitivemakaticity.com>',
        to: recipientEmail || 'test-email@example.com',
        subject,
        html,
      });
      if (sendResult?.error) {
        console.error(
          `⚠️ ${logLabel} email to ${recipientEmail} was rejected by Resend:`,
          sendResult.error.message,
        );
      } else {
        console.log(
          `✅ ${logLabel} email successfully dispatched to ${recipientEmail} (id: ${sendResult?.data?.id})`,
        );
      }
    } catch (emailError) {
      const errorMessage =
        emailError instanceof Error ? emailError.message : String(emailError);
      console.error(`⚠️ ${logLabel} email dispatch skipped or failed:`, errorMessage);
    }
  }

  // THE MASTER ITIL 4 TRIGGER WITH LIVE EMAIL DISPATCH
  async executeConfirmationWorkflow(token: string, bookingId: string) {
    const client = SupabaseFactory.createUserClient(token);

    // GAP FIX: this used to be a totally unguarded update -- no .eq('status', ...)
    // at all -- so confirming an 'expired' (or even 'cancelled') booking
    // silently succeeded: it flipped straight back to 'confirmed', fired the
    // real ITIL service-request trigger, and sent the customer a "Your
    // Booking is Confirmed!" email, with zero acknowledgment it had expired.
    // 'expired' is only ever meant to be reinstated through the deliberate
    // late-proof-upload path (checkBookingForProofUpload above), never
    // silently via Confirm. Scoping the update itself to status='pending'
    // (not a separate check-then-update) closes the race the same way the
    // partial unique index already does for createPendingBooking -- the DB
    // either flips a genuinely-pending row, or matches nothing at all.
    // .maybeSingle() + explicit null check, not .single(), so a wrong status
    // surfaces as a clear 409 instead of the opaque "Cannot coerce the
    // result to a single JSON object" crash.
    const { data: bookingUpdate, error: bookingError } = await client
      .schema('booking')
      .from('bookings')
      .update({ status: 'confirmed' })
      .eq('booking_id', bookingId)
      .eq('status', 'pending')
      .select()
      .maybeSingle();

    if (bookingError) {
      if (
        bookingError.code === '23505' &&
        bookingError.message?.includes('unique_booking_slot')
      ) {
        throw new RpcException({
          statusCode: 409,
          message:
            'This time slot is no longer available -- another active booking already claimed it.',
        });
      }
      throw new RpcException(bookingError.message);
    }
    if (!bookingUpdate) {
      const { data: current } = await client
        .schema('booking')
        .from('bookings')
        .select('status')
        .eq('booking_id', bookingId)
        .maybeSingle();
      if (!current)
        throw new RpcException({
          statusCode: 404,
          message: 'Booking not found.',
        });
      throw new RpcException({
        statusCode: 409,
        message: `This booking can't be confirmed -- its status is '${current.status}', not 'pending'.${current.status === 'expired' ? ' An expired booking is only reinstated by the customer uploading payment proof, not by confirming it directly.' : ''}`,
      });
    }

    // 2. ITIL 4 TRIGGER: A Postgres trigger (trigger_create_service_request_on_confirm,
    // firing on booking.bookings UPDATE) already auto-creates the Service Request stub
    // in qr_tracking.service_requests the instant status flips to 'confirmed' above —
    // fetch the row it made instead of inserting our own, which always collided with it.
    const { data: requestData, error: requestError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select()
      .eq('booking_id', bookingUpdate.booking_id)
      .single();

    if (requestError) throw new RpcException(requestError.message);

    // 3. Automated Email Dispatch via Resend
    try {
      // GAP FIX: same CI-quota-exhaustion reasoning as sendOwnerEmail above
      // -- skips the real network call only when CI's own
      // DISABLE_EMAIL_SENDING flag is set, never in local/dev.
      if (process.env.DISABLE_EMAIL_SENDING === 'true') {
        console.log(
          '📧 Email sending disabled (test environment) — skipped booking confirmation email.',
        );
      } else {
        const { Resend } = require('resend');

        // Pull key securely from your .env file
        const apiKey = process.env.RESEND_API_KEY;

        // GAP FIX: previously always sent to TEST_RECEIVER_EMAIL, regardless
        // of whose booking this was — every real/test confirmation landed in
        // one inbox. Resolve the real pet owner's email here instead; admin
        // client because a Front Desk caller reading another user's
        // core.users row is a cross-user read, which RLS silently filters to
        // zero rows for a user-scoped client (same gap already fixed this
        // session for staff/owner name resolution elsewhere). Falls back to
        // TEST_RECEIVER_EMAIL only if that lookup genuinely finds nothing —
        // never blocks the real confirm action over a missing email.
        const adminClient = SupabaseFactory.createAdminClient();
        const { data: owner } = await adminClient
          .schema('core')
          .from('users')
          .select('email')
          .eq('user_id', bookingUpdate.owner_id)
          .maybeSingle();
        const recipientEmail = owner?.email || process.env.TEST_RECEIVER_EMAIL;

        if (!apiKey || apiKey.startsWith('re_your_actual')) {
          console.warn(
            '⚠️ Resend API Key is missing or unconfigured in .env file.',
          );
        } else {
          const resend = new Resend(apiKey);

          const sendResult = await resend.emails.send({
            from: 'Pawsitive Pet Hotel <noreply@mail.pawsitivemakaticity.com>',
            to: recipientEmail || 'test-email@example.com',
            subject: 'Your Booking is Confirmed! 🐾',
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e0e0e0; padding: 20px; border-radius: 10px;">
                <h2 style="color: #2c3e50; border-bottom: 2px solid #f1c40f; padding-bottom: 10px;">Booking Confirmed! 🐾</h2>
                <p>Hi There,</p>
                <p>Great news! Your booking request has been officially reviewed and <strong>confirmed</strong> by our front desk team.</p>

                <div style="background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
                  <p style="margin: 5px 0;"><strong>Booking Reference ID:</strong> ${bookingUpdate.booking_id}</p>
                  <p style="margin: 5px 0;"><strong>Appointment Date:</strong> ${bookingUpdate.booking_date}</p>
                  <p style="margin: 5px 0;"><strong>Status:</strong> <span style="color: #27ae60; font-weight: bold;">Confirmed</span></p>
                </div>

                <p>An internal ITIL service ticket (ID: <code>${requestData.request_id}</code>) has been issued for your pet's stay. No telephone verification is required.</p>
                ${
                  bookingUpdate.payment_status !== 'paid'
                    ? `<div style="background-color: #fff3e0; border: 1px solid #ffcc80; padding: 12px; border-radius: 5px; margin: 15px 0;">
                        <p style="margin: 0; color: #8a4a00;"><strong>One more step:</strong> we still haven't received your payment proof for this booking. Please log in to your account, go to your Booked Services, and upload it as soon as possible -- if it doesn't arrive in time, this reservation will be automatically released.</p>
                      </div>`
                    : ''
                }
                <br/>
                <p>See you and your furry friend soon!</p>
                <hr style="border: none; border-top: 1px solid #e0e0e0; margin-top: 20px;" />
                <p style="font-size: 12px; color: #7f8c8d; text-align: center;">Pawsitive Pet Hotel, Inc. • Automated System Notification</p>
              </div>
            `,
          });
          // GAP FIX: this logged success unconditionally, regardless of what
          // Resend's response actually said -- Resend returns a real
          // rejection as DATA (e.g. its sandbox-domain restriction: "You can
          // only send testing emails to your own email address"), it doesn't
          // throw, so every failed send to a real customer still logged as a
          // success. Confirmed live this was hiding a real, ongoing delivery
          // failure for any recipient other than the Resend account's own
          // verified address.
          if (sendResult?.error) {
            console.error(
              `⚠️ Booking confirmation email to ${recipientEmail} was rejected by Resend:`,
              sendResult.error.message,
            );
          } else {
            console.log(
              `✅ Automated confirmation email successfully dispatched to ${recipientEmail} (id: ${sendResult?.data?.id})`,
            );
          }
        }
      }
    } catch (emailError) {
      // Safely extract the message from an unknown type error
      const errorMessage =
        emailError instanceof Error ? emailError.message : String(emailError);
      console.error('⚠️ Email dispatch skipped or failed:', errorMessage);
    }

    return {
      success: true,
      booking_id: bookingUpdate.booking_id,
      status: 'Confirmed',
      service_request_id: requestData.request_id,
      owner_id: bookingUpdate.owner_id,
      message:
        'Booking confirmed. ITIL Service Request generated and Email dispatched.',
    };
  }

  // GAP FIX: the FE's Staff Assignments tab (FrontdeskTaskAssignmentPage.jsx)
  // was writing reassignments to a local-only store, silently layered on
  // top of the real auto-balanced assigned_staff_id, never reconciled.
  // Confirmed business decisions: this directly overwrites the real
  // column (keeps assignBalancedStaff's own load-counting query, which
  // reads this same column, accurate for every booking after it) — no
  // parallel "manual override" field. No specialization check against the
  // service type (Front Desk's manual judgment is trusted, same as the
  // FE's own unfiltered staff picker) — only that the target is a real,
  // active Attendant/Groomer account, not garbage data. Front Desk and
  // Manager both have write access here (gated in the controller) —
  // Business Owner stays excluded. (Corrected: this comment used to say
  // "Front Desk only... Manager/BO stay read-only," which turned out to
  // contradict the FE's own actual design — ManagerView.jsx was already
  // deliberately wiring Manager into this same action. Confirmed live via
  // a real 403, then widened to match the FE's real, intended behavior.)
  // Locked once the booking's real service request has completed — matches the FE's own
  // lock-on-Completed behavior, keyed off the real completion signal
  // (qr_tracking.service_requests.status), not the booking's own status.
  async reassignStaff(payload: { bookingId: string; staffId?: string | null }) {
    const adminClient = SupabaseFactory.createAdminClient();

    const { data: booking, error: bookingError } = await adminClient
      .schema('booking')
      .from('bookings')
      .select('booking_date')
      .eq('booking_id', payload.bookingId)
      .maybeSingle();
    if (bookingError) throw new RpcException(bookingError.message);
    if (!booking)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found.',
      });

    const { data: request } = await adminClient
      .schema('qr_tracking')
      .from('service_requests')
      .select('status')
      .eq('booking_id', payload.bookingId)
      .maybeSingle();
    if (request && ['completed', 'closed'].includes(request.status)) {
      throw new RpcException({
        statusCode: 409,
        message:
          'This booking is already completed — staff assignment can no longer be changed.',
      });
    }

    let assignedSpecialization: string | null = null;
    if (payload.staffId) {
      const { data: staff, error: staffError } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, role_id, is_active, specialization')
        .eq('user_id', payload.staffId)
        .maybeSingle();
      if (staffError) throw new RpcException(staffError.message);
      if (staff?.role_id !== 3 || !staff?.is_active) {
        throw new RpcException({
          statusCode: 400,
          message: 'staff_id must be a real, active Attendant/Groomer account.',
        });
      }
      assignedSpecialization = staff.specialization || null;

      // Same day-off check as the auto-balancer, for consistency — only
      // excludes an explicit day-off, never requires proof of being
      // scheduled (see assignBalancedStaff's own comment on why).
      const dayOfWeek = new Date(
        `${booking.booking_date}T00:00:00Z`,
      ).getUTCDay();
      const { data: dayOff } = await adminClient
        .schema('staff')
        .from('shift_schedule')
        .select('schedule_id')
        .eq('staff_id', payload.staffId)
        .eq('day_of_week', dayOfWeek)
        .eq('is_day_off', true)
        .maybeSingle();
      if (dayOff) {
        throw new RpcException({
          statusCode: 409,
          message:
            "This staff member has a scheduled day off on this booking's date.",
        });
      }
    }

    const { data, error } = await adminClient
      .schema('booking')
      .from('bookings')
      .update({
        assigned_staff_id: payload.staffId || null,
        updated_at: new Date().toISOString(),
      })
      .eq('booking_id', payload.bookingId)
      .select('booking_id, assigned_staff_id')
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found.',
      });

    return {
      success: true,
      booking_id: data.booking_id,
      assigned_staff_id: data.assigned_staff_id,
      assigned_specialization: assignedSpecialization,
      message: data.assigned_staff_id ? 'Staff assigned.' : 'Staff unassigned.',
    };
  }

  async updateBookingStatus(token: string, bookingId: string, status: string) {
    const client = SupabaseFactory.createUserClient(token);
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .update({ status: status.toLowerCase() })
      .eq('booking_id', bookingId)
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    return { success: true, booking_id: data.booking_id, status };
  }

  // GAP FIX: internal-only — reached exclusively via a TCP call from the
  // gateway's payments flow after billing-service records a payment
  // proof's approval/rejection. Deliberately separate from `status`
  // above (that's the booking's own operational lifecycle — pending/
  // confirmed/checked_in/... — reusing it for payment state would
  // collide with the slot-conflict and cancellable-status checks that
  // already key off those exact values). Admin client: this is a
  // system-internal write triggered by a Front Desk/Manager/BO review
  // action, not something the submitting Pet Owner's own session does.
  async setBookingPaymentStatus(payload: {
    bookingId: string;
    paymentStatus: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('booking')
      .from('bookings')
      .update({
        payment_status: payload.paymentStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('booking_id', payload.bookingId)
      .select('booking_id, owner_id, payment_status')
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found.',
      });

    // GAP FIX, 2026-12-01: tells the Pet Owner their payment actually went
    // through -- only fires on 'paid' (an approval), never on 'rejected'
    // (reviewWaiver-style rejection emails are a separate, un-requested
    // concern, out of scope here).
    if (payload.paymentStatus === 'paid') {
      await this.sendOwnerEmail(
        data.owner_id,
        'Payment Confirmed 🐾',
        `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e0e0e0; padding: 20px; border-radius: 10px;">
            <h2 style="color: #2c3e50; border-bottom: 2px solid #f1c40f; padding-bottom: 10px;">Payment Confirmed 🐾</h2>
            <p>Hi there,</p>
            <p>We've verified your payment proof -- your reservation fee has been <strong>confirmed</strong>.</p>
            <div style="background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <p style="margin: 5px 0;"><strong>Booking Reference ID:</strong> ${data.booking_id}</p>
            </div>
            <p>See you and your furry friend soon!</p>
            <hr style="border: none; border-top: 1px solid #e0e0e0; margin-top: 20px;" />
            <p style="font-size: 12px; color: #7f8c8d; text-align: center;">Pawsitive Pet Hotel, Inc. • Automated System Notification</p>
          </div>
        `,
        'Payment-confirmed',
      );
    }

    return {
      success: true,
      booking_id: data.booking_id,
      payment_status: data.payment_status,
    };
  }

  async rescheduleBooking(payload: any) {
    BookingService.rejectIfPast(payload.new_date, payload.new_time_slot);

    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .update({
        booking_date: payload.new_date,
        appointment_time: payload.new_time_slot,
        status: 'pending',
      })
      .eq('booking_id', payload.bookingId)
      .select()
      .single();

    if (error) throw new RpcException(error.message);

    return {
      success: true,
      booking_id: data.booking_id,
      status: 'Pending',
      booking_date: data.booking_date,
      time_slot: data.appointment_time,
    };
  }

  // GAP FIX: Front Desk's "Request Discount" modal wrote straight to a
  // local-only store — approving one there never touched the real price.
  // total_price is never overwritten (business decision): discount_amount
  // is resolved here, server-side, from the booking's own real total_price
  // — the FE's "Booking Total" input is free-text today and never trusted,
  // same pattern as payment-proof amounts/the reservation fee earlier.
  // Discretionary, no server-side % cap — Business Owner's own approval
  // below is the real control (confirmed business decision).
  async requestDiscount(payload: {
    token: string;
    bookingId: string;
    requestedBy: string;
    percent: number;
    reason: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: booking, error: fetchError } = await client
      .schema('booking')
      .from('bookings')
      .select('booking_id, status, total_price, discount_status')
      .eq('booking_id', payload.bookingId)
      .maybeSingle();

    if (fetchError) throw new RpcException(fetchError.message);
    if (!booking)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found.',
      });

    if (!['pending', 'confirmed'].includes(booking.status)) {
      throw new RpcException({
        statusCode: 409,
        message: `Cannot request a discount on a booking that is "${booking.status}" — only pending or confirmed bookings are eligible.`,
      });
    }
    if (booking.discount_status === 'pending') {
      throw new RpcException({
        statusCode: 409,
        message:
          'This booking already has a discount request awaiting Business Owner review.',
      });
    }
    if (!booking.total_price || booking.total_price <= 0) {
      throw new RpcException({
        statusCode: 400,
        message: 'This booking has no total_price on record — contact support.',
      });
    }

    const discountAmount =
      Math.round(booking.total_price * (payload.percent / 100) * 100) / 100;

    const { error: updateError } = await client
      .schema('booking')
      .from('bookings')
      .update({
        discount_status: 'pending',
        discount_percent: payload.percent,
        discount_amount: discountAmount,
        discount_reason: payload.reason,
        discount_requested_by: payload.requestedBy,
        discount_reviewed_by: null,
        discount_reviewed_at: null,
        discount_decision_note: null,
        updated_at: new Date().toISOString(),
      })
      .eq('booking_id', payload.bookingId);

    if (updateError) throw new RpcException(updateError.message);

    return {
      success: true,
      booking_id: payload.bookingId,
      discount_status: 'pending',
      discount_percent: payload.percent,
      discount_amount: discountAmount,
      message: 'Discount request submitted for Business Owner approval.',
    };
  }

  // Business Owner only (enforced at the gateway) — re-review guarded the
  // same way payments' approve/reject already is (billing-service.service.ts).
  async reviewDiscount(payload: {
    token: string;
    bookingId: string;
    reviewedBy: string;
    decision: 'approved' | 'rejected';
    note?: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: booking, error: fetchError } = await client
      .schema('booking')
      .from('bookings')
      .select('booking_id, discount_status, total_price, discount_amount')
      .eq('booking_id', payload.bookingId)
      .maybeSingle();

    if (fetchError) throw new RpcException(fetchError.message);
    if (!booking)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found.',
      });
    if (booking.discount_status !== 'pending') {
      throw new RpcException({
        statusCode: 409,
        message: `This booking has no pending discount request to review (current: "${booking.discount_status || 'none'}").`,
      });
    }

    const { error: updateError } = await client
      .schema('booking')
      .from('bookings')
      .update({
        discount_status: payload.decision,
        discount_reviewed_by: payload.reviewedBy,
        discount_reviewed_at: new Date().toISOString(),
        discount_decision_note: payload.note || null,
        updated_at: new Date().toISOString(),
      })
      .eq('booking_id', payload.bookingId);

    if (updateError) throw new RpcException(updateError.message);

    const discountedTotal =
      payload.decision === 'approved'
        ? Math.round((booking.total_price - booking.discount_amount) * 100) /
          100
        : null;

    return {
      success: true,
      booking_id: payload.bookingId,
      discount_status: payload.decision,
      discounted_total: discountedTotal,
      message:
        payload.decision === 'approved'
          ? 'Discount approved.'
          : 'Discount rejected.',
    };
  }
}
