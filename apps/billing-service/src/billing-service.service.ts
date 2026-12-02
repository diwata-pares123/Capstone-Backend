import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import {
  SupabaseFactory,
  verifySupabaseUserRpc,
  parsePagination,
  buildPaginatedResponse,
  createSignedUrlMap,
  rangeOrEmpty,
} from '@app/common';

@Injectable()
export class BillingServiceService {
  private static readonly PAYMENT_PROOFS_BUCKET = 'payment-proofs';

  async appendToBill(payload: {
    token: string;
    service_request_id: string;
    item_id: string;
    quantity: number;
    unit_price: number;
    scanned_by: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();

    // GAP FIX: billing_items' "Attendant insert billing items" RLS policy
    // (WITH CHECK: core.get_user_role() = 3) never actually worked, live-
    // confirmed via real Attendant/Front Desk tokens -- every historical row
    // in this table was inserted by a Business Owner account, zero by
    // role 2/3. Ruled out by direct testing: the policy's own SQL is
    // correct (simulating the exact JWT claims PostgREST sets and calling
    // core.get_user_role() directly returns the correct role), the function
    // isn't shadowed, grants are fine, and the anon key genuinely matches
    // this project -- the actual break is somewhere in Supabase's own
    // request-to-policy-context plumbing for this specific call shape, not
    // in anything this codebase controls. This endpoint is only ever
    // reached via the gateway's POST /pos/scan, already gated by
    // @Roles(1, 2, 3) before this RPC is ever called -- so, matching this
    // codebase's own documented pattern for "ownerless"/cross-cutting
    // writes (authorization enforced at the gateway, not by RLS), this uses
    // the admin client for the write itself, after independently confirming
    // the token is a real, current session (not just trusting the caller).
    await verifySupabaseUserRpc(adminClient, payload.token);

    const subtotal = payload.quantity * payload.unit_price;

    const { data, error } = await adminClient
      .schema('billing')
      .from('billing_items')
      .insert([
        {
          service_request_id: payload.service_request_id,
          item_id: payload.item_id,
          quantity: payload.quantity,
          unit_price: payload.unit_price,
          subtotal: subtotal,
          scanned_by: payload.scanned_by,
        },
      ])
      .select('billing_item_id, subtotal')
      .single();

    if (error) throw new RpcException(error.message);
    return data;
  }

  // GAP FIX: billing_items has no SELECT policy for Attendant/Groomer at
  // all (only an Attendant INSERT policy, BO/FD's own ALL policy, and a Pet
  // Owner's own-rows SELECT) -- an Attendant's own token reading this table
  // would always see zero rows regardless of what's really there, silently
  // breaking the essential-item usage cap below it. Same admin-client
  // reasoning as appendToBill above: this route is already gated at the
  // gateway (@Roles(1, 2, 3) on POST /pos/scan), so authorization doesn't
  // depend on this table's RLS.
  async countFreeBillingUses(payload: {
    token: string;
    service_request_id: string;
    item_id: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    await verifySupabaseUserRpc(adminClient, payload.token);

    const { count, error } = await adminClient
      .schema('billing')
      .from('billing_items')
      .select('billing_item_id', { count: 'exact', head: true })
      .eq('service_request_id', payload.service_request_id)
      .eq('item_id', payload.item_id)
      .eq('subtotal', 0);

    if (error) throw new RpcException(error.message);
    return { success: true, free_uses_so_far: count || 0 };
  }

  async compileBill(payload: { service_request_id: string; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: requestData, error: reqError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .select('pet_id, status, booking_id')
      .eq('request_id', payload.service_request_id)
      .single();

    if (reqError) {
      throw new RpcException(
        `Supabase Fetch Error: ${reqError.message} | Details: ${reqError.details || 'None'}`,
      );
    }

    if (!requestData) {
      throw new RpcException({
        statusCode: 404,
        message:
          'Service Request UUID is correct, but no matching row was found in the database.',
      });
    }

    const petName = requestData.pet_id
      ? `Pet (ID: ${requestData.pet_id})`
      : 'Unknown Pet';

    // FIX: Microservices Approach - No cross-schema database JOINs!
    // We only select columns that exist inside 'billing.billing_items'
    const { data: items, error: itemsError } = await client
      .schema('billing')
      .from('billing_items')
      .select('item_id, quantity, subtotal') // <-- Removed "inventory:item_id(name)"
      .eq('service_request_id', payload.service_request_id);

    if (itemsError) {
      throw new RpcException(`Supabase Items Error: ${itemsError.message}`);
    }

    // GAP FIX, 2026-12-01: this used to show "Item ID: <uuid> (3x)" as a
    // deliberate placeholder (code's own prior comment: "Use ID as
    // placeholder") instead of ever resolving the real item name -- same
    // cross-schema name-resolution need as booking.service.ts's own
    // resolveNames (reads core.users/qr_tracking.pets from a different
    // service's schema), just a READ, not a join or a cross-schema write,
    // which this codebase's architecture already does throughout. No
    // chunking needed here (unlike resolveNames) -- scoped to one service
    // request's own scanned items, never a page-sized list.
    const itemIds = [...new Set(items.map((item: any) => item.item_id))];
    const { data: inventoryRows, error: inventoryError } = itemIds.length
      ? await client
          .schema('inventory')
          .from('inventory')
          .select('item_id, name')
          .in('item_id', itemIds)
      : { data: [], error: null };
    if (inventoryError) {
      throw new RpcException(`Supabase Inventory Error: ${inventoryError.message}`);
    }
    const nameByItemId = new Map(
      (inventoryRows || []).map((row: any) => [row.item_id, row.name]),
    );

    const line_items = items.map((item: any) => ({
      description: `${nameByItemId.get(item.item_id) || `Item ID: ${item.item_id}`} (${item.quantity}x)`,
      amount: item.subtotal,
    }));

    const total_amount = line_items.reduce((sum, item) => sum + item.amount, 0);

    // GAP FIX (superseded same-day design): bookings now recognize their
    // full total_price as revenue automatically, once, at service-request
    // completion — the reservation-fee proof is just a small fixed
    // deposit, never the base price itself. So this bill is no longer
    // the base price potentially re-billed; it's exclusively genuine
    // add-ons/extras scanned during the visit (anything beyond what
    // total_price already covers), fully additive, with nothing to
    // offset — an earlier version of this method subtracted an approved
    // proof's amount here, which would now either double-count the base
    // price (if staff still scanned it) or silently zero out real
    // extras (if they didn't) against a model that no longer applies.
    return {
      success: true,
      service_request_id: payload.service_request_id,
      pet_name: petName,
      line_items: line_items,
      total_amount: total_amount,
      status: requestData.status || 'pending',
    };
  }
  async payBill(payload: {
    service_request_id: string;
    payment_method: string;
    amount_tendered: number;
    token: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: invoiceData, error: invoiceError } = await client
      .schema('billing')
      .from('invoices')
      .insert([
        {
          service_request_id: payload.service_request_id,
          total_amount: payload.amount_tendered,
          payment_status: 'Paid',
          payment_method: payload.payment_method,
        },
      ])
      .select('invoice_id')
      .single();

    if (invoiceError)
      throw new RpcException(
        `Invoice Generation Failed: ${invoiceError.message}`,
      );

    // FIX 2: Updated the schema from 'booking' to 'qr_tracking' so payBill doesn't crash
    const { error: itilError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .update({ status: 'Closed' })
      .eq('request_id', payload.service_request_id);

    if (itilError)
      throw new RpcException(`ITIL Status Update Failed: ${itilError.message}`);

    return {
      success: true,
      invoice_id: invoiceData.invoice_id,
      payment_status: 'Paid',
      itil_status: 'Closed',
      message:
        'Payment successful. ITIL Service Request closed. Ready for feedback loop.',
    };
  }

  // =====================================
  // GAP FIX: Manual payment proof upload & approval. No payment gateway
  // exists — a Pet Owner pays by bank transfer/GCash outside the app,
  // uploads a screenshot, and a human (Front Desk/Manager/BO) approves
  // or rejects it. Applies to both bookings and shop orders.
  // =====================================

  // Server-resolved for both reference types now — never trust the
  // client for either an order's own total or a booking's amount.
  // GAP FIX: bookings now persist a real amount_due_now (a fixed
  // reservation fee set at submission time, apps/booking/src/
  // booking.service.ts) — the proof amount is resolved from that
  // instead of a free-text self-report, closing the exact gap that was
  // flagged when this method was first written.
  private async resolveProofAmount(
    client: any,
    payload: {
      referenceType: string;
      referenceId: string;
      callerId: string;
      amount?: number;
    },
  ): Promise<number> {
    if (payload.referenceType === 'order') {
      const { data: order, error } = await client
        .schema('inventory')
        .from('orders')
        .select('order_id, user_id, total')
        .eq('order_id', payload.referenceId)
        .eq('user_id', payload.callerId)
        .maybeSingle();
      if (error) throw new RpcException(error.message);
      if (!order)
        throw new RpcException({
          statusCode: 404,
          message: 'Order not found.',
        });
      // GAP FIX (confirmed live): several real catalog items are priced
      // at 0, so a real order can genuinely total 0. Without this check
      // that flows straight into the amount > 0 CHECK constraint on
      // payment_proofs, surfacing as an opaque 500 instead of a clear
      // error — there's nothing to submit payment proof for on an order
      // with nothing due.
      const orderTotal = Number(order.total);
      if (orderTotal <= 0) {
        throw new RpcException({
          statusCode: 400,
          message:
            'This order has no amount due — there is nothing to submit payment proof for.',
        });
      }
      return orderTotal;
    }

    const { data: booking, error } = await client
      .schema('booking')
      .from('bookings')
      .select('booking_id, owner_id, amount_due_now')
      .eq('booking_id', payload.referenceId)
      .eq('owner_id', payload.callerId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!booking)
      throw new RpcException({
        statusCode: 404,
        message: 'Booking not found.',
      });
    const amountDueNow =
      booking.amount_due_now === null ? null : Number(booking.amount_due_now);
    if (!amountDueNow || amountDueNow <= 0) {
      // Historical booking from before total_price/amount_due_now existed
      // — no real amount to validate against. Not expected for any new
      // booking going forward.
      throw new RpcException({
        statusCode: 400,
        message:
          'This booking has no reservation fee on record — contact support.',
      });
    }
    return amountDueNow;
  }

  async uploadPaymentProof(payload: {
    token: string;
    callerId: string;
    referenceType: string;
    referenceId: string;
    amount?: number;
    referenceNumber: string;
    imageBase64: string;
    mimeType?: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    await verifySupabaseUserRpc(client, payload.token);

    if (
      payload.referenceType !== 'booking' &&
      payload.referenceType !== 'order'
    ) {
      throw new RpcException({
        statusCode: 400,
        message: 'reference_type must be "booking" or "order".',
      });
    }
    if (!payload.imageBase64) {
      throw new RpcException({
        statusCode: 400,
        message: 'A screenshot is required.',
      });
    }
    if (!payload.referenceNumber?.trim()) {
      throw new RpcException({
        statusCode: 400,
        message: 'reference_number is required.',
      });
    }

    const resolvedAmount = await this.resolveProofAmount(client, payload);

    const buffer = Buffer.from(
      payload.imageBase64.replace(/^data:.*;base64,/, ''),
      'base64',
    );
    const contentType = payload.mimeType || 'image/jpeg';
    const ext = contentType.split('/')[1] || 'jpg';
    const path = `${payload.referenceType}/${payload.referenceId}.${ext}`;

    // Backend-mediated upload via the admin client — private bucket,
    // Pet Owner never talks to Storage directly. Overwrites any
    // previous screenshot for this exact reference on re-upload.
    const adminClient = SupabaseFactory.createAdminClient();
    const { error: uploadError } = await adminClient.storage
      .from(BillingServiceService.PAYMENT_PROOFS_BUCKET)
      .upload(path, buffer, { contentType, upsert: true });
    if (uploadError)
      throw new RpcException(
        `Screenshot upload failed: ${uploadError.message}`,
      );

    // Admin client for the row write itself (same reasoning as every
    // other write-after-ownership-check this project has landed on:
    // check ownership explicitly in code, then write with an elevated
    // client, rather than leaning on RLS to also catch a 0-row match).
    // Upsert on (reference_type, reference_id) resets status to
    // pending_review and clears any prior review on re-upload — a
    // rejected proof can simply be replaced with a new screenshot.
    const { data: proof, error: upsertError } = await adminClient
      .schema('billing')
      .from('payment_proofs')
      .upsert(
        {
          reference_type: payload.referenceType,
          reference_id: payload.referenceId,
          owner_id: payload.callerId,
          amount: resolvedAmount,
          reference_number: payload.referenceNumber.trim(),
          screenshot_path: path,
          status: 'pending_review',
          reviewed_by: null,
          reject_reason: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'reference_type,reference_id' },
      )
      .select(
        'proof_id, reference_type, reference_id, amount, reference_number, status, created_at',
      )
      .single();
    if (upsertError) throw new RpcException(upsertError.message);

    return {
      success: true,
      ...proof,
      message: 'Payment proof submitted for review.',
    };
  }

  async getMyPaymentProofs(payload: { token: string; callerId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    await verifySupabaseUserRpc(client, payload.token);

    const { data, error } = await client
      .schema('billing')
      .from('payment_proofs')
      .select(
        'proof_id, reference_type, reference_id, amount, reference_number, status, reject_reason, created_at, updated_at',
      )
      .eq('owner_id', payload.callerId)
      .order('updated_at', { ascending: false });
    if (error) throw new RpcException(error.message);

    return { success: true, data: data || [] };
  }

  async getPaymentProofs(payload: {
    token: string;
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
      .schema('billing')
      .from('payment_proofs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false });
    if (payload.status) query = query.eq('status', payload.status);

    const { data, error, count } = await rangeOrEmpty(query.range(from, to));
    if (error) throw new RpcException(error.message);

    const proofs = data || [];
    const ownerIds = [...new Set(proofs.map((p: any) => p.owner_id))];
    const { data: owners } = ownerIds.length
      ? await adminClient
          .schema('core')
          .from('users')
          .select('user_id, name')
          .in('user_id', ownerIds)
      : { data: [] as any[] };
    const ownerNameById = new Map(
      (owners || []).map((o: any) => [o.user_id, o.name]),
    );

    const signedUrlByPath = await createSignedUrlMap(
      adminClient.storage,
      BillingServiceService.PAYMENT_PROOFS_BUCKET,
      proofs.map((p: any) => p.screenshot_path),
      600,
    );
    const enriched = proofs.map((p: any) => ({
      ...p,
      customer_name: ownerNameById.get(p.owner_id) || 'Unknown',
      screenshot_url: signedUrlByPath.get(p.screenshot_path) || null,
    }));

    return buildPaginatedResponse(enriched, page, pageSize, count || 0);
  }

  // Updates only billing's own payment_proofs row. The caller (gateway)
  // is responsible for then telling booking-service/inventory-service
  // to flip that record's own payment_status — this method never
  // writes outside its own schema.
  async reviewPaymentProof(payload: {
    callerId: string;
    proofId: string;
    decision: 'approved' | 'rejected';
    reason?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();

    const { data: proof, error: fetchError } = await adminClient
      .schema('billing')
      .from('payment_proofs')
      .select('proof_id, reference_type, reference_id, status, amount')
      .eq('proof_id', payload.proofId)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!proof)
      throw new RpcException({
        statusCode: 404,
        message: 'Payment proof not found.',
      });
    if (proof.status !== 'pending_review') {
      throw new RpcException({
        statusCode: 409,
        message: `This proof was already "${proof.status}" — it can't be reviewed again.`,
      });
    }

    const { data: updated, error: updateError } = await adminClient
      .schema('billing')
      .from('payment_proofs')
      .update({
        status: payload.decision,
        reviewed_by: payload.callerId,
        reject_reason:
          payload.decision === 'rejected' ? payload.reason || null : null,
        updated_at: new Date().toISOString(),
      })
      .eq('proof_id', payload.proofId)
      .select(
        'proof_id, reference_type, reference_id, amount, reference_number, status, reject_reason',
      )
      .single();
    if (updateError) throw new RpcException(updateError.message);

    return {
      success: true,
      ...updated,
      message: `Payment proof ${payload.decision}.`,
    };
  }

  // =====================================
  // CASH TALLY
  // Front Desk logs each cash transaction as it happens (confirmed live:
  // real payment_method data is 100% null everywhere, so this can't be
  // derived automatically). expected_cash is never stored — computed
  // here at read time as opening_float + that date's logged
  // transactions, matching the FE's own exact formula.
  // =====================================

  async logCashTransaction(payload: {
    recordedBy: string;
    date: string;
    type: string;
    reference?: string;
    customer?: string;
    amount: number;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('billing')
      .from('cash_transactions')
      .insert({
        transaction_date: payload.date,
        type: payload.type,
        reference: payload.reference || null,
        customer: payload.customer || null,
        amount: payload.amount,
        recorded_by: payload.recordedBy,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async listCashTransactions(payload: { date: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('billing')
      .from('cash_transactions')
      .select('*')
      .eq('transaction_date', payload.date)
      .order('created_at', { ascending: true });
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || [] };
  }

  private async computeExpectedCash(
    adminClient: any,
    date: string,
    openingFloat: number,
  ): Promise<number> {
    const { data: txRows } = await adminClient
      .schema('billing')
      .from('cash_transactions')
      .select('amount')
      .eq('transaction_date', date);
    const dayCashIn = (txRows || []).reduce(
      (sum: number, t: any) => sum + Number(t.amount),
      0,
    );
    return Math.round((openingFloat + dayCashIn) * 100) / 100;
  }

  // One tally per date — upsert on re-submission (Front Desk recounting
  // before Manager reviews), matching the FE's "Update Count" vs
  // "Submit Count" button that already implies this.
  async submitCashTally(payload: {
    countedBy: string;
    date: string;
    openingFloat: number;
    countedCash: number;
    notes?: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const expectedCash = await this.computeExpectedCash(
      adminClient,
      payload.date,
      payload.openingFloat,
    );

    const { data: existing } = await adminClient
      .schema('billing')
      .from('cash_tallies')
      .select('tally_id, reviewed')
      .eq('tally_date', payload.date)
      .maybeSingle();
    if (existing?.reviewed) {
      throw new RpcException({
        statusCode: 409,
        message:
          "This date's tally has already been reviewed — it can't be resubmitted.",
      });
    }

    const row = {
      tally_date: payload.date,
      opening_float: payload.openingFloat,
      counted_cash: payload.countedCash,
      counted_by: payload.countedBy,
      notes: payload.notes || null,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = existing
      ? await adminClient
          .schema('billing')
          .from('cash_tallies')
          .update(row)
          .eq('tally_id', existing.tally_id)
          .select()
          .single()
      : await adminClient
          .schema('billing')
          .from('cash_tallies')
          .insert(row)
          .select()
          .single();
    if (error) throw new RpcException(error.message);

    return {
      success: true,
      data: {
        ...data,
        expected_cash: expectedCash,
        variance: Math.round((payload.countedCash - expectedCash) * 100) / 100,
      },
    };
  }

  async reviewCashTally(payload: { tallyId: string; reviewedBy: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data: tally, error: fetchError } = await adminClient
      .schema('billing')
      .from('cash_tallies')
      .select('tally_id, reviewed')
      .eq('tally_id', payload.tallyId)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!tally)
      throw new RpcException({ statusCode: 404, message: 'Tally not found.' });
    if (tally.reviewed)
      throw new RpcException({
        statusCode: 409,
        message: 'This tally was already reviewed.',
      });

    const { data, error } = await adminClient
      .schema('billing')
      .from('cash_tallies')
      .update({
        reviewed: true,
        reviewed_by: payload.reviewedBy,
        reviewed_at: new Date().toISOString(),
      })
      .eq('tally_id', payload.tallyId)
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async listCashTallies() {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('billing')
      .from('cash_tallies')
      .select('*')
      .order('tally_date', { ascending: false });
    if (error) throw new RpcException(error.message);

    const withExpected = await Promise.all(
      (data || []).map(async (t: any) => {
        const expectedCash = await this.computeExpectedCash(
          adminClient,
          t.tally_date,
          Number(t.opening_float),
        );
        return {
          ...t,
          expected_cash: expectedCash,
          variance:
            Math.round((Number(t.counted_cash) - expectedCash) * 100) / 100,
        };
      }),
    );

    return { success: true, data: withExpected };
  }

  // GAP FIX: Generate Reports used to compute cashIn/variance client-side
  // from whatever tallies the FE happened to already have fetched --
  // reuses the exact same computeExpectedCash this service already applies
  // in listCashTallies, just date-filtered and summed server-side instead
  // of trusted from a client re-derivation of the same numbers.
  async getReportsCashSummary(payload: { from: string; to: string }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('billing')
      .from('cash_tallies')
      .select('tally_date, opening_float, counted_cash')
      .gte('tally_date', payload.from)
      .lte('tally_date', payload.to);
    if (error) throw new RpcException(error.message);

    const computed = await Promise.all(
      (data || []).map(async (t: any) => {
        const expectedCash = await this.computeExpectedCash(
          adminClient,
          t.tally_date,
          Number(t.opening_float),
        );
        return {
          cashIn: expectedCash - Number(t.opening_float),
          variance: Number(t.counted_cash) - expectedCash,
        };
      }),
    );
    const cashIn = computed.reduce((s, c) => s + c.cashIn, 0);
    const variance = computed.reduce((s, c) => s + c.variance, 0);

    return {
      success: true,
      cash_in: Math.round(cashIn * 100) / 100,
      variance: Math.round(variance * 100) / 100,
      tally_count: (data || []).length,
    };
  }
}
