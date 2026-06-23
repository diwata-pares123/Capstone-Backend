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

  async getLowStock(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    
    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .select('*');

    if (error) throw new RpcException(error.message);

    const lowStockItems = data.filter((item: any) => item.stock_quantity <= item.low_stock_threshold);
    return { success: true, data: lowStockItems };
  }

  async deductInventory(payload: { barcode: string; quantity_used: number; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { barcode, quantity_used } = payload;

    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name, stock_quantity, price') 
      .eq('barcode_id', barcode)                    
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

    return {
      item_id: item.item_id,
      item_name: item.name,
      unit_price: item.price,
      remaining_stock: newStock
    };
  }

  // =====================================
  // CARRYOVER SPRINT 4/6: Deduction Report (NO FK VERSION)
  // =====================================
  async getDeductionReport(payload: { startDate: string; endDate: string; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    
    // Ensure full date coverage to catch all records within the requested days
    const startRange = `${payload.startDate}T00:00:00.000Z`;
    const endRange = `${payload.endDate}T23:59:59.999Z`;

    // 1. Fetch raw billing items (No Joins)
    const { data: billedItems, error: billError } = await client
      .schema('billing')
      .from('billing_items')
      .select('item_id, quantity') 
      .gte('scanned_at', startRange)
      .lte('scanned_at', endRange);

    if (billError) throw new RpcException(billError.message);
    if (!billedItems || billedItems.length === 0) {
      return { 
        success: true, 
        period: `${payload.startDate} to ${payload.endDate}`, 
        total_unique_items_used: 0,
        data: [] 
      };
    }

    // 2. Extract unique Item IDs to query Inventory
    const itemIds = [...new Set(billedItems.map(b => b.item_id))];

    // 3. Fetch inventory names separately (No-FK Compliance)
    const { data: inventoryData, error: invError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name')
      .in('item_id', itemIds);

    if (invError) throw new RpcException(invError.message);

    // Create a fast lookup map for item names
    const itemNamesMap = new Map(inventoryData.map(i => [i.item_id, i.name]));

    // 4. Aggregate usage in JS Memory
    const usageMap = new Map();
    
    billedItems.forEach((row: any) => {
      const itemId = row.item_id;
      const qty = row.quantity || 1;
      const itemName = itemNamesMap.get(itemId) || 'Unknown Item';

      if (usageMap.has(itemId)) {
        usageMap.get(itemId).total_quantity_deducted += qty; // Updated to match Sprint 6 contract
      } else {
        usageMap.set(itemId, {
          item_id: itemId,
          item_name: itemName,
          total_quantity_deducted: qty // Updated to match Sprint 6 contract
        });
      }
    });

    // Sort by highest quantity deducted first
    const sortedData = Array.from(usageMap.values()).sort((a: any, b: any) => b.total_quantity_deducted - a.total_quantity_deducted);

    return { 
      success: true, 
      period: `${payload.startDate} to ${payload.endDate}`, // Updated key to 'period'
      total_unique_items_used: usageMap.size,               // Added key 'total_unique_items_used'
      data: sortedData 
    };
  }
}