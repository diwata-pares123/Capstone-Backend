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
    
    // Fetch Pet info via ITIL Service Request relationship
    const { data: requestData, error: reqError } = await client
      .schema('booking')
      .from('service_requests')
      .select('pet_id, status, pets:pet_id(name)')
      .eq('request_id', payload.service_request_id)
      .single();

    if (reqError || !requestData) throw new RpcException('Service Request not found');

    // FIX: Safely extract pet name whether Supabase returned an Array or Object
    const petData = requestData.pets as any;
    const petName = Array.isArray(petData) ? petData[0]?.name : petData?.name;

    // Fetch all appended billing items
    const { data: items, error: itemsError } = await client
      .schema('billing')
      .from('billing_items')
      .select('quantity, subtotal, inventory:item_id(name)')
      .eq('service_request_id', payload.service_request_id);

    if (itemsError) throw new RpcException(itemsError.message);

    // Transform database rows (NO PLACEHOLDERS, purely dynamic data)
    const line_items = items.map((item: any) => ({
      description: `${item.inventory?.name || 'Service Item'} (${item.quantity}x)`,
      amount: item.subtotal
    }));

    // Dynamic total calculation based strictly on database entries
    const total_amount = line_items.reduce((sum, item) => sum + item.amount, 0);

    return {
      success: true,
      service_request_id: payload.service_request_id,
      pet_name: petName || 'Unknown Pet',
      line_items: line_items,
      total_amount: total_amount,
      status: "pending"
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

    const { error: itilError } = await client
      .schema('booking')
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