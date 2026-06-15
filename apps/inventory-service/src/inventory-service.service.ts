import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common'; // <-- Using your exact architecture pattern

@Injectable()
export class InventoryServiceService {

  // [GAP FIX] GET /api/inventory
  async getCatalog(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    
    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .select('*')
      .order('item_name', { ascending: true });

    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  // [GAP FIX] POST /api/inventory
  async registerProduct(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { barcode, item_name, category, stock_quantity, reorder_level, unit_price } = payload;

    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .insert([{
        barcode,
        item_name,
        category,
        stock_quantity,
        reorder_level,
        unit_price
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

    const { error: updateError } = await client
      .schema('inventory')
      .from('inventory')
      .update({ stock_quantity: newStock })
      .eq('item_id', item_id);

    if (updateError) throw new RpcException(updateError.message);

    const { data: txData, error: txError } = await client
      .schema('inventory')
      .from('transactions')
      .insert([{
        item_id: item_id,
        transaction_type: 'IN',
        quantity: quantity_added,
      }])
      .select('transaction_id')
      .single();

    if (txError) throw new RpcException(txError.message);

    return {
      success: true,
      transaction_id: txData.transaction_id,
      new_stock_quantity: newStock,
      message: 'Inventory restocked and transaction logged.'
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

    const lowStockItems = data.filter((item: any) => item.stock_quantity <= item.reorder_level);
    return { success: true, data: lowStockItems };
  }

  // POST /api/pos/scan (ORCHESTRATOR STEP 1)
  async deductInventory(payload: { barcode: string; quantity_used: number; token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { barcode, quantity_used } = payload;

    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, item_name, stock_quantity, unit_price')
      .eq('barcode', barcode)
      .single();

    if (fetchError || !item) {
      throw new RpcException('Barcode not recognized in inventory.');
    }

    if (item.stock_quantity < quantity_used) {
      throw new RpcException(`Insufficient stock for ${item.item_name}. Only ${item.stock_quantity} left.`);
    }

    const newStock = item.stock_quantity - quantity_used;

    const { error: updateError } = await client
      .schema('inventory')
      .from('inventory')
      .update({ stock_quantity: newStock })
      .eq('item_id', item.item_id);

    if (updateError) throw new RpcException(updateError.message);

    await client
      .schema('inventory')
      .from('transactions')
      .insert([{
        item_id: item.item_id,
        transaction_type: 'OUT',
        quantity: quantity_used,
      }]);

    return {
      item_id: item.item_id,
      item_name: item.item_name,
      unit_price: item.unit_price,
      remaining_stock: newStock
    };
  }
}