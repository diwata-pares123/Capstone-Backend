import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common';

@Injectable()
export class BillingServiceService {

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
      .select('pet_id, status')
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

    return {
      success: true,
      service_request_id: payload.service_request_id,
      pet_name: petName,
      line_items: line_items,
      total_amount: total_amount,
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
}