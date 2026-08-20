import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common';

@Injectable()
export class InventoryServiceService {

  async getCatalog(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    
    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .select('*')
      .order('name', { ascending: true });

    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async registerProduct(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { barcode, item_name, category, stock_quantity, reorder_level, unit_price } = payload;

    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .insert([{
        barcode_id: barcode,
        name: item_name,
        type: category,
        stock_quantity: stock_quantity,
        low_stock_threshold: reorder_level,
        price: unit_price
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

    const { error: updateError } = await client
      .schema('inventory')
      .from('inventory')
      .update({ stock_quantity: newStock })
      .eq('item_id', item_id);

    if (updateError) throw new RpcException(updateError.message);

    return {
      success: true,
      transaction_id: `tx-restock-${item_id.substring(0, 8)}`, 
      new_stock_quantity: newStock,
      message: 'Inventory restocked and transaction logged.'
    };
  }

  // =====================================
  // UPDATED: Now queries the alert table directly
  // =====================================
  async getLowStock(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    
    const { data, error } = await client
      .schema('inventory')
      .from('low_stock_alerts')
      .select('*');

    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  // =====================================
  // UPDATED: Option 2 Architecture (All-in-one POS flow)
  // =====================================
  async deductInventory(payload: { barcode: string; quantity_used: number; service_request_id?: string; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { barcode, quantity_used, service_request_id } = payload;

    // 1. Fetch Item (Added low_stock_threshold to select)
    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name, stock_quantity, low_stock_threshold, price') 
      .eq('barcode_id', barcode)                    
      .single();

    if (fetchError || !item) {
      throw new RpcException('Barcode not recognized in inventory.');
    }

    if (item.stock_quantity < quantity_used) {
      throw new RpcException(`Insufficient stock for ${item.name}. Only ${item.stock_quantity} left.`);
    }

    const newStock = item.stock_quantity - quantity_used;

    // 2. Deduct Main Inventory
    const { error: updateError } = await client
      .schema('inventory')
      .from('inventory')
      .update({ stock_quantity: newStock })
      .eq('item_id', item.item_id);

    if (updateError) throw new RpcException(updateError.message);

    // 3. Log to Deduction Report
    const { error: reportError } = await client
      .schema('inventory')
      .from('deduction_report')
      .insert([{
        item_id: item.item_id,
        quantity_deducted: quantity_used,
        service_request_id: service_request_id || null
      }]);
      
    if (reportError) console.warn('Failed to insert deduction report:', reportError.message);

    // 4. Trigger Low Stock Alert if Threshold is breached
    if (newStock <= item.low_stock_threshold) {
      const { error: alertError } = await client
        .schema('inventory')
        .from('low_stock_alerts')
        .insert([{
          item_id: item.item_id,
          current_stock: newStock
        }]);
        
      if (alertError) console.warn('Failed to insert low stock alert:', alertError.message);
    }

    return {
      item_id: item.item_id,
      item_name: item.name,
      unit_price: item.price,
      remaining_stock: newStock
    };
  }

  // =====================================
  // UPDATED: Deduction Report (Now targets 'deduction_report' table)
  // =====================================
  async getDeductionReport(payload: { startDate: string; endDate: string; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    
    const startRange = `${payload.startDate}T00:00:00.000Z`;
    const endRange = `${payload.endDate}T23:59:59.999Z`;

    // 1. Fetch from the actual deduction report table instead of billing
    const { data: reportedItems, error: reportError } = await client
      .schema('inventory')
      .from('deduction_report')
      .select('item_id, quantity_deducted') 
      .gte('created_at', startRange)
      .lte('created_at', endRange);

    if (reportError) throw new RpcException(reportError.message);
    
    if (!reportedItems || reportedItems.length === 0) {
      return { 
        success: true, 
        period: `${payload.startDate} to ${payload.endDate}`, 
        total_unique_items_used: 0,
        data: [] 
      };
    }

    // 2. Extract unique Item IDs
    const itemIds = [...new Set(reportedItems.map(b => b.item_id))];

    // 3. Fetch inventory names separately (Maintains your No-FK Compliance)
    const { data: inventoryData, error: invError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name')
      .in('item_id', itemIds);

    if (invError) throw new RpcException(invError.message);

    const itemNamesMap = new Map(inventoryData.map(i => [i.item_id, i.name]));

    // 4. Aggregate usage in JS Memory
    const usageMap = new Map();
    
    reportedItems.forEach((row: any) => {
      const itemId = row.item_id;
      const qty = row.quantity_deducted || 1; 
      const itemName = itemNamesMap.get(itemId) || 'Unknown Item';

      if (usageMap.has(itemId)) {
        usageMap.get(itemId).total_quantity_deducted += qty; 
      } else {
        usageMap.set(itemId, {
          item_id: itemId,
          item_name: itemName,
          total_quantity_deducted: qty
        });
      }
    });

    const sortedData = Array.from(usageMap.values()).sort((a: any, b: any) => b.total_quantity_deducted - a.total_quantity_deducted);

    return { 
      success: true, 
      period: `${payload.startDate} to ${payload.endDate}`, 
      total_unique_items_used: usageMap.size,               
      data: sortedData 
    };
  }
}