import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory, verifySupabaseUserRpc, parsePagination, buildPaginatedResponse } from '@app/common';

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
    const client = SupabaseFactory.createUserClient(payload.token);
    const subtotal = payload.quantity * payload.unit_price;

    const { data, error } = await client
      .schema('billing')
      .from('billing_items')
      .insert([{
        service_request_id: payload.service_request_id,
        item_id: payload.item_id,
        quantity: payload.quantity,
        unit_price: payload.unit_price,
        subtotal: subtotal,
        scanned_by: payload.scanned_by
      }])
      .select('billing_item_id, subtotal')
      .single();

    if (error) throw new RpcException(error.message);
    return data;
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
      throw new RpcException(`Supabase Fetch Error: ${reqError.message} | Details: ${reqError.details || 'None'}`);
    }
    
    if (!requestData) {
      throw new RpcException({ statusCode: 404, message: 'Service Request UUID is correct, but no matching row was found in the database.' });
    }

    const petName = requestData.pet_id ? `Pet (ID: ${requestData.pet_id})` : 'Unknown Pet';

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

    // FIX: Map the data in Node.js instead of relying on the database
    const line_items = items.map((item: any) => ({
      description: `Item ID: ${item.item_id} (${item.quantity}x)`, // Use ID as placeholder
      amount: item.subtotal
    }));

    const total_amount = line_items.reduce((sum, item) => sum + item.amount, 0);

    // GAP FIX: a booking's manual payment proof (GCash/bank transfer,
    // uploaded and approved before the visit) covers the base service
    // price — Front Desk may still scan that same base price (and any
    // add-ons used during the stay) onto this same bill as line items,
    // same as before. Without this offset, collecting payment here
    // would double-charge the customer for what they already paid
    // upfront. amount_prepaid is 0 whenever there's no approved proof
    // for this booking, so an unrelated/never-prepaid visit compiles
    // exactly as it always has.
    let amountPrepaid = 0;
    if (requestData.booking_id) {
      const { data: approvedProof } = await client
        .schema('billing')
        .from('payment_proofs')
        .select('amount')
        .eq('reference_type', 'booking')
        .eq('reference_id', requestData.booking_id)
        .eq('status', 'approved')
        .maybeSingle();
      amountPrepaid = approvedProof ? Number(approvedProof.amount) : 0;
    }

    return {
      success: true,
      service_request_id: payload.service_request_id,
      pet_name: petName,
      line_items: line_items,
      total_amount: total_amount,
      amount_prepaid: amountPrepaid,
      balance_due: Math.max(total_amount - amountPrepaid, 0),
      status: requestData.status || "pending"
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
      .insert([{
        service_request_id: payload.service_request_id,
        total_amount: payload.amount_tendered,
        payment_status: 'Paid',
        payment_method: payload.payment_method
      }])
      .select('invoice_id')
      .single();

    if (invoiceError) throw new RpcException(`Invoice Generation Failed: ${invoiceError.message}`);

    // FIX 2: Updated the schema from 'booking' to 'qr_tracking' so payBill doesn't crash
    const { error: itilError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .update({ status: 'Closed' }) 
      .eq('request_id', payload.service_request_id);

    if (itilError) throw new RpcException(`ITIL Status Update Failed: ${itilError.message}`);

    return {
      success: true,
      invoice_id: invoiceData.invoice_id,
      payment_status: "Paid",
      itil_status: "Closed",
      message: "Payment successful. ITIL Service Request closed. Ready for feedback loop."
    };
  }

  // =====================================
  // GAP FIX: Manual payment proof upload & approval. No payment gateway
  // exists — a Pet Owner pays by bank transfer/GCash outside the app,
  // uploads a screenshot, and a human (Front Desk/Manager/BO) approves
  // or rejects it. Applies to both bookings and shop orders.
  // =====================================

  // Server-resolved for an order (never trust the client for its own
  // total). Self-reported for a booking — no price list exists on a
  // booking itself, so Front Desk visually verifies the screenshot
  // matches before approving.
  private async resolveProofAmount(client: any, payload: { referenceType: string; referenceId: string; callerId: string; amount?: number }): Promise<number> {
    if (payload.referenceType === 'order') {
      const { data: order, error } = await client
        .schema('inventory')
        .from('orders')
        .select('order_id, user_id, total')
        .eq('order_id', payload.referenceId)
        .eq('user_id', payload.callerId)
        .maybeSingle();
      if (error) throw new RpcException(error.message);
      if (!order) throw new RpcException({ statusCode: 404, message: 'Order not found.' });
      // GAP FIX (confirmed live): several real catalog items are priced
      // at 0, so a real order can genuinely total 0. Without this check
      // that flows straight into the amount > 0 CHECK constraint on
      // payment_proofs, surfacing as an opaque 500 instead of a clear
      // error — there's nothing to submit payment proof for on an order
      // with nothing due.
      const orderTotal = Number(order.total);
      if (orderTotal <= 0) {
        throw new RpcException({ statusCode: 400, message: 'This order has no amount due — there is nothing to submit payment proof for.' });
      }
      return orderTotal;
    }

    const { data: booking, error } = await client
      .schema('booking')
      .from('bookings')
      .select('booking_id, owner_id')
      .eq('booking_id', payload.referenceId)
      .eq('owner_id', payload.callerId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!booking) throw new RpcException({ statusCode: 404, message: 'Booking not found.' });
    if (!payload.amount || Number(payload.amount) <= 0) {
      throw new RpcException({ statusCode: 400, message: 'amount is required for a booking payment proof.' });
    }
    return Number(payload.amount);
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

    if (payload.referenceType !== 'booking' && payload.referenceType !== 'order') {
      throw new RpcException({ statusCode: 400, message: 'reference_type must be "booking" or "order".' });
    }
    if (!payload.imageBase64) {
      throw new RpcException({ statusCode: 400, message: 'A screenshot is required.' });
    }
    if (!payload.referenceNumber?.trim()) {
      throw new RpcException({ statusCode: 400, message: 'reference_number is required.' });
    }

    const resolvedAmount = await this.resolveProofAmount(client, payload);

    const buffer = Buffer.from(payload.imageBase64.replace(/^data:.*;base64,/, ''), 'base64');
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
    if (uploadError) throw new RpcException(`Screenshot upload failed: ${uploadError.message}`);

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
      .select('proof_id, reference_type, reference_id, amount, reference_number, status, created_at')
      .single();
    if (upsertError) throw new RpcException(upsertError.message);

    return { success: true, ...proof, message: 'Payment proof submitted for review.' };
  }

  async getMyPaymentProofs(payload: { token: string; callerId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    await verifySupabaseUserRpc(client, payload.token);

    const { data, error } = await client
      .schema('billing')
      .from('payment_proofs')
      .select('proof_id, reference_type, reference_id, amount, reference_number, status, reject_reason, created_at, updated_at')
      .eq('owner_id', payload.callerId)
      .order('updated_at', { ascending: false });
    if (error) throw new RpcException(error.message);

    return { success: true, data: data || [] };
  }

  async getPaymentProofs(payload: { token: string; status?: string; page?: string | number; pageSize?: string | number }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { page, pageSize, from, to } = parsePagination(payload.page, payload.pageSize);

    let query = adminClient
      .schema('billing')
      .from('payment_proofs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false });
    if (payload.status) query = query.eq('status', payload.status);

    const { data, error, count } = await query.range(from, to);
    if (error) throw new RpcException(error.message);

    const proofs = data || [];
    const ownerIds = [...new Set(proofs.map((p: any) => p.owner_id))];
    const { data: owners } = ownerIds.length
      ? await adminClient.schema('core').from('users').select('user_id, name').in('user_id', ownerIds)
      : { data: [] as any[] };
    const ownerNameById = new Map((owners || []).map((o: any) => [o.user_id, o.name]));

    const enriched = await Promise.all(
      proofs.map(async (p: any) => {
        const { data: signed } = await adminClient.storage
          .from(BillingServiceService.PAYMENT_PROOFS_BUCKET)
          .createSignedUrl(p.screenshot_path, 600);
        return {
          ...p,
          customer_name: ownerNameById.get(p.owner_id) || 'Unknown',
          screenshot_url: signed?.signedUrl || null,
        };
      }),
    );

    return buildPaginatedResponse(enriched, page, pageSize, count || 0);
  }

  // Updates only billing's own payment_proofs row. The caller (gateway)
  // is responsible for then telling booking-service/inventory-service
  // to flip that record's own payment_status — this method never
  // writes outside its own schema.
  async reviewPaymentProof(payload: { callerId: string; proofId: string; decision: 'approved' | 'rejected'; reason?: string }) {
    const adminClient = SupabaseFactory.createAdminClient();

    const { data: proof, error: fetchError } = await adminClient
      .schema('billing')
      .from('payment_proofs')
      .select('proof_id, reference_type, reference_id, status, amount')
      .eq('proof_id', payload.proofId)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!proof) throw new RpcException({ statusCode: 404, message: 'Payment proof not found.' });
    if (proof.status !== 'pending_review') {
      throw new RpcException({ statusCode: 409, message: `This proof was already "${proof.status}" — it can't be reviewed again.` });
    }

    const { data: updated, error: updateError } = await adminClient
      .schema('billing')
      .from('payment_proofs')
      .update({
        status: payload.decision,
        reviewed_by: payload.callerId,
        reject_reason: payload.decision === 'rejected' ? (payload.reason || null) : null,
        updated_at: new Date().toISOString(),
      })
      .eq('proof_id', payload.proofId)
      .select('proof_id, reference_type, reference_id, amount, reference_number, status, reject_reason')
      .single();
    if (updateError) throw new RpcException(updateError.message);

    return { success: true, ...updated, message: `Payment proof ${payload.decision}.` };
  }
}