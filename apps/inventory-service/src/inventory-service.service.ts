import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common';

@Injectable()
export class InventoryServiceService {

  // [GAP FIX] GET /api/inventory
  async getCatalog(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    
    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .select('*')
      .order('name', { ascending: true }); // Column is 'name'

    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  // [GAP FIX] POST /api/inventory
  async registerProduct(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { barcode, item_name, category, stock_quantity, reorder_level, unit_price } = payload;

    // Maps frontend payload to Candice's exact database columns
    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .insert([{
        barcode_id: barcode,                 // Schema: barcode_id
        name: item_name,                     // Schema: name
        type: category,                      // Schema: type
        stock_quantity: stock_quantity,      // Schema: stock_quantity
        low_stock_threshold: reorder_level,  // Schema: low_stock_threshold
        price: unit_price                    // Schema: price
      }])
      .select('item_id')
      .single();

    if (error) throw new RpcException(error.message);
    
    return { 
      success: true, 
      item_id: data.item_id, 
      message: 'Product registered successfully.' 
    };
  }

  // POST /api/inventory/restock
  async restockItem(payload: { item_id: string; quantity_added: number; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { item_id, quantity_added } = payload;

    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('inventory')
      .select('stock_quantity')
      .eq('item_id', item_id)
      .single();

    if (fetchError || !item) throw new RpcException('Item not found');

    const newStock = item.stock_quantity + quantity_added;

    // Table 'transactions' does not exist in schema; updating stock count directly
    const { error: updateError } = await client
      .schema('inventory')
      .from('inventory')
      .update({ stock_quantity: newStock })
      .eq('item_id', item_id);

    if (updateError) throw new RpcException(updateError.message);

    return {
      success: true,
      transaction_id: null, // Omitted due to schema layout
      new_stock_quantity: newStock,
      message: 'Inventory restocked directly in catalog.'
    };
  }

  // GET /api/inventory/low-stock
  async getLowStock(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    
    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .select('*');

    if (error) throw new RpcException(error.message);

    // Compares stock_quantity against low_stock_threshold
    const lowStockItems = data.filter((item: any) => item.stock_quantity <= item.low_stock_threshold);
    return { success: true, data: lowStockItems };
  }

  // POST /api/pos/scan (ORCHESTRATOR STEP 1)
  async deductInventory(payload: { barcode: string; quantity_used: number; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { barcode, quantity_used } = payload;

    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name, stock_quantity, price') // Columns: name, price
      .eq('barcode_id', barcode)                    // Column: barcode_id
      .single();

    if (fetchError || !item) {
      throw new RpcException('Barcode not recognized in inventory.');
    }

    if (item.stock_quantity < quantity_used) {
      throw new RpcException(`Insufficient stock for ${item.name}. Only ${item.stock_quantity} left.`);
    }

    const newStock = item.stock_quantity - quantity_used;

    const { error: updateError } = await client
      .schema('inventory')
      .from('inventory')
      .update({ stock_quantity: newStock })
      .eq('item_id', item.item_id);

    if (updateError) throw new RpcException(updateError.message);

    // Returns mapped contract naming conventions expected by your POS Orchestrator Gateway
    return {
      item_id: item.item_id,
      item_name: item.name,
      unit_price: item.price,
      remaining_stock: newStock
    };
  }

  // GET /api/inventory/report
  async getDeductionReport(payload: { startDate: string; endDate: string; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    
    // Compiles items used by querying scanned entries in billing_items
    const { data, error } = await client
      .schema('billing')
      .from('billing_items')
      .select(`
        billing_item_id,
        service_request_id,
        quantity,
        unit_price,
        subtotal,
        scanned_at,
        inventory!inner ( name, type, barcode_id )
      `) // Explicit inner join with inventory
      .gte('scanned_at', payload.startDate)
      .lte('scanned_at', payload.endDate);

    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }
}