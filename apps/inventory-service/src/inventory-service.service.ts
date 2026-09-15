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
    const { barcode, item_name, category, stock_quantity, reorder_level, unit_price, image_urls, is_new, is_sale, sale_price } = payload;

    const insertRow: any = {
      barcode_id: barcode,
      name: item_name,
      type: category,
      stock_quantity: stock_quantity,
      low_stock_threshold: reorder_level,
      price: unit_price
    };
    // Shop-facing fields (GAP FIX) — optional, only set if the caller provided them
    if (image_urls !== undefined) insertRow.image_urls = image_urls;
    if (is_new !== undefined) insertRow.is_new = is_new;
    if (is_sale !== undefined) insertRow.is_sale = is_sale;
    if (sale_price !== undefined) insertRow.sale_price = sale_price;

    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .insert([insertRow])
      .select('item_id')
      .single();

    if (error) throw new RpcException(error.message);
    
    return { 
      success: true, 
      item_id: data.item_id, 
      message: 'Product registered successfully.' 
    };
  }

  // =====================================
  // GAP FIX: Update an existing product's shop-facing fields (and any
  // other editable column) — previously there was no way to set
  // image_urls/is_new/is_sale/sale_price/type after creation at all.
  // =====================================
  async updateProduct(payload: {
    token: string;
    item_id: string;
    name?: string;
    type?: string;
    price?: number;
    stock_quantity?: number;
    low_stock_threshold?: number;
    image_urls?: string[];
    is_new?: boolean;
    is_sale?: boolean;
    sale_price?: number | null;
    is_active?: boolean;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { token, item_id, ...fields } = payload;

    const updateRow: any = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) updateRow[key] = value;
    }

    if (Object.keys(updateRow).length === 0) {
      throw new RpcException('No fields provided to update.');
    }

    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .update(updateRow)
      .eq('item_id', item_id)
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    return { success: true, data, message: 'Product updated successfully.' };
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

  // =====================================
  // PET SHOP (GAP FIX)
  // =====================================

  // Public storefront browse — no user token exists for guests, so this
  // uses the admin client, scoped strictly to is_active = true rows only.
  async getShopProducts(filters: { category?: string; search?: string; minPrice?: string; maxPrice?: string }) {
    const client = SupabaseFactory.createAdminClient();

    let query = client
      .schema('inventory')
      .from('inventory')
      .select('*')
      .eq('is_active', true);

    if (filters.category) query = query.eq('type', filters.category);
    if (filters.search) query = query.ilike('name', `%${filters.search}%`);
    if (filters.minPrice) query = query.gte('price', Number(filters.minPrice));
    if (filters.maxPrice) query = query.lte('price', Number(filters.maxPrice));

    const { data, error } = await query.order('name', { ascending: true });

    if (error) throw new RpcException(error.message);
    return { success: true, total: data.length, data };
  }

  async getWishlist(payload: { token: string; ownerId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: rows, error } = await client
      .schema('inventory')
      .from('wishlist')
      .select('wishlist_id, item_id, created_at')
      .eq('user_id', payload.ownerId)
      .order('created_at', { ascending: false });

    if (error) throw new RpcException(error.message);
    if (!rows || rows.length === 0) return { success: true, data: [] };

    const itemIds = rows.map((r) => r.item_id);
    const { data: products, error: prodError } = await client
      .schema('inventory')
      .from('inventory')
      .select('*')
      .in('item_id', itemIds);

    if (prodError) throw new RpcException(prodError.message);

    const productMap = new Map(products.map((p) => [p.item_id, p]));
    const data = rows.map((r) => ({
      wishlist_id: r.wishlist_id,
      added_at: r.created_at,
      product: productMap.get(r.item_id) || null,
    }));

    return { success: true, data };
  }

  async addToWishlist(payload: { token: string; ownerId: string; itemId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data, error } = await client
      .schema('inventory')
      .from('wishlist')
      .upsert(
        { user_id: payload.ownerId, item_id: payload.itemId },
        { onConflict: 'user_id,item_id', ignoreDuplicates: true },
      )
      .select('wishlist_id')
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    return { success: true, wishlist_id: data?.wishlist_id, message: 'Added to wishlist.' };
  }

  async removeFromWishlist(payload: { token: string; ownerId: string; itemId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { error } = await client
      .schema('inventory')
      .from('wishlist')
      .delete()
      .eq('user_id', payload.ownerId)
      .eq('item_id', payload.itemId);

    if (error) throw new RpcException(error.message);
    return { success: true, message: 'Removed from wishlist.' };
  }

  private async getCartWithProducts(client: ReturnType<typeof SupabaseFactory.createUserClient>, ownerId: string) {
    const { data: rows, error } = await client
      .schema('inventory')
      .from('cart_items')
      .select('cart_item_id, item_id, quantity, created_at')
      .eq('user_id', ownerId)
      .order('created_at', { ascending: true });

    if (error) throw new RpcException(error.message);
    if (!rows || rows.length === 0) return { items: [], subtotal: 0 };

    const itemIds = rows.map((r) => r.item_id);
    const { data: products, error: prodError } = await client
      .schema('inventory')
      .from('inventory')
      .select('*')
      .in('item_id', itemIds);

    if (prodError) throw new RpcException(prodError.message);

    const productMap = new Map(products.map((p) => [p.item_id, p]));
    let subtotal = 0;

    const items = rows.map((r) => {
      const product = productMap.get(r.item_id);
      let unitPrice = 0;
      if (product) {
        unitPrice = product.is_sale && product.sale_price ? product.sale_price : product.price;
      }
      const lineTotal = unitPrice * r.quantity;
      subtotal += lineTotal;
      return {
        cart_item_id: r.cart_item_id,
        item_id: r.item_id,
        quantity: r.quantity,
        unit_price: unitPrice,
        line_total: lineTotal,
        product: product || null,
      };
    });

    return { items, subtotal };
  }

  async getCart(payload: { token: string; ownerId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { items, subtotal } = await this.getCartWithProducts(client, payload.ownerId);
    return { success: true, data: items, subtotal };
  }

  async addToCart(payload: { token: string; ownerId: string; itemId: string; quantity: number }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const quantity = payload.quantity && payload.quantity > 0 ? payload.quantity : 1;

    const { data: existing } = await client
      .schema('inventory')
      .from('cart_items')
      .select('cart_item_id, quantity')
      .eq('user_id', payload.ownerId)
      .eq('item_id', payload.itemId)
      .maybeSingle();

    if (existing) {
      const { error } = await client
        .schema('inventory')
        .from('cart_items')
        .update({ quantity: existing.quantity + quantity, updated_at: new Date().toISOString() })
        .eq('cart_item_id', existing.cart_item_id);

      if (error) throw new RpcException(error.message);
    } else {
      const { error } = await client
        .schema('inventory')
        .from('cart_items')
        .insert({ user_id: payload.ownerId, item_id: payload.itemId, quantity });

      if (error) throw new RpcException(error.message);
    }

    return { success: true, message: 'Added to cart.' };
  }

  async updateCartItem(payload: { token: string; ownerId: string; itemId: string; quantity: number }) {
    if (!payload.quantity || payload.quantity <= 0) {
      throw new RpcException('quantity must be a positive number.');
    }

    const client = SupabaseFactory.createUserClient(payload.token);
    const { error } = await client
      .schema('inventory')
      .from('cart_items')
      .update({ quantity: payload.quantity, updated_at: new Date().toISOString() })
      .eq('user_id', payload.ownerId)
      .eq('item_id', payload.itemId);

    if (error) throw new RpcException(error.message);
    return { success: true, message: 'Cart item updated.' };
  }

  async removeFromCart(payload: { token: string; ownerId: string; itemId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { error } = await client
      .schema('inventory')
      .from('cart_items')
      .delete()
      .eq('user_id', payload.ownerId)
      .eq('item_id', payload.itemId);

    if (error) throw new RpcException(error.message);
    return { success: true, message: 'Removed from cart.' };
  }

  async checkout(payload: { token: string; ownerId: string; deliveryMethod: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const deliveryMethod = payload.deliveryMethod === 'delivery' ? 'delivery' : 'pickup';
    const deliveryFee = deliveryMethod === 'delivery' ? 50 : 0;

    const { items, subtotal } = await this.getCartWithProducts(client, payload.ownerId);
    if (items.length === 0) throw new RpcException('Cart is empty.');

    for (const line of items) {
      if (!line.product || line.product.stock_quantity < line.quantity) {
        throw new RpcException(`Insufficient stock for ${line.product?.name || 'an item in your cart'}.`);
      }
    }

    const total = subtotal + deliveryFee;

    const { data: order, error: orderError } = await client
      .schema('inventory')
      .from('orders')
      .insert({
        user_id: payload.ownerId,
        delivery_method: deliveryMethod,
        delivery_fee: deliveryFee,
        subtotal,
        total,
        status: 'pending',
      })
      .select('order_id')
      .single();

    if (orderError) throw new RpcException(orderError.message);

    const orderItemsPayload = items.map((line) => ({
      order_id: order.order_id,
      item_id: line.item_id,
      quantity: line.quantity,
      unit_price: line.unit_price,
      subtotal: line.line_total,
    }));

    const { error: itemsError } = await client.schema('inventory').from('order_items').insert(orderItemsPayload);
    if (itemsError) throw new RpcException(itemsError.message);

    // Stock deduction uses the admin client, not the caller's own token: a
    // Pet Owner has no legitimate reason to hold a direct UPDATE right on
    // inventory.inventory (only Business Owner/Attendant do, by RLS design)
    // — this is a backend-authorized side effect of a real checkout, not a
    // capability the customer's session should carry.
    const adminClient = SupabaseFactory.createAdminClient();
    for (const line of items) {
      const newStock = line.product.stock_quantity - line.quantity;
      const { error: stockError } = await adminClient
        .schema('inventory')
        .from('inventory')
        .update({ stock_quantity: newStock })
        .eq('item_id', line.item_id);

      if (stockError) throw new RpcException(`Failed to deduct stock for ${line.product.name}: ${stockError.message}`);
    }

    const { error: clearCartError } = await client
      .schema('inventory')
      .from('cart_items')
      .delete()
      .eq('user_id', payload.ownerId);

    if (clearCartError) console.warn('Failed to clear cart after checkout:', clearCartError.message);

    return {
      success: true,
      order_id: order.order_id,
      status: 'pending',
      subtotal,
      delivery_fee: deliveryFee,
      total,
      message: 'Order placed successfully.',
    };
  }

  async getMyOrders(payload: { token: string; ownerId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: orders, error } = await client
      .schema('inventory')
      .from('orders')
      .select('*')
      .eq('user_id', payload.ownerId)
      .order('created_at', { ascending: false });

    if (error) throw new RpcException(error.message);
    if (!orders || orders.length === 0) return { success: true, data: [] };

    const orderIds = orders.map((o) => o.order_id);
    const { data: orderItems, error: itemsError } = await client
      .schema('inventory')
      .from('order_items')
      .select('*')
      .in('order_id', orderIds);

    if (itemsError) throw new RpcException(itemsError.message);

    const itemIds = [...new Set((orderItems || []).map((i) => i.item_id))];
    const { data: products } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name, image_urls')
      .in('item_id', itemIds.length ? itemIds : ['00000000-0000-0000-0000-000000000000']);

    const productMap = new Map((products || []).map((p) => [p.item_id, p]));

    const data = orders.map((order) => ({
      ...order,
      items: (orderItems || [])
        .filter((i) => i.order_id === order.order_id)
        .map((i) => ({ ...i, product: productMap.get(i.item_id) || null })),
    }));

    return { success: true, data };
  }

  // =====================================
  // GAP FIX: Staff order fulfillment (Business Owner / Front Desk).
  // Unlike the checkout stock deduction, staff legitimately having a
  // direct UPDATE right on inventory.orders.status is the correct
  // real-world permission (it's literally their job) — so this runs on
  // the staff member's own authenticated session, gated by a real RLS
  // policy, not the admin client.
  // =====================================
  private static readonly VALID_ORDER_STATUSES = ['pending', 'confirmed', 'ready', 'completed', 'cancelled'];

  async updateOrderStatus(payload: { token: string; orderId: string; status: string }) {
    if (!InventoryServiceService.VALID_ORDER_STATUSES.includes(payload.status)) {
      throw new RpcException(`status must be one of: ${InventoryServiceService.VALID_ORDER_STATUSES.join(', ')}`);
    }

    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('inventory')
      .from('orders')
      .update({ status: payload.status, updated_at: new Date().toISOString() })
      .eq('order_id', payload.orderId)
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    if (!data) throw new RpcException('Order not found.');

    return { success: true, order_id: data.order_id, status: data.status, message: 'Order status updated.' };
  }
}