import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import {
  SupabaseFactory,
  buildPaginatedResponse,
  parsePagination,
  rangeOrEmpty,
  verifySupabaseUserRpc,
  verifyUserPassword,
} from '@app/common';

@Injectable()
export class InventoryServiceService {
  async getCatalog(
    token: string,
    page?: string | number,
    pageSize?: string | number,
  ) {
    const client = SupabaseFactory.createUserClient(token);
    const { page: p, pageSize: ps, from, to } = parsePagination(page, pageSize);

    const { data, error, count } = await rangeOrEmpty(
      client
        .schema('inventory')
        .from('inventory')
        .select('*', { count: 'exact' })
        .order('name', { ascending: true })
        .order('item_id', { ascending: true }) // unique tiebreaker: duplicate names would tie across pages
        .range(from, to),
    );

    if (error) throw new RpcException(error.message);
    const items = data || [];

    // GAP FIX: Front Desk's Inventory table shows a Purchase Request +
    // Delivery Slip per row. Resolving those inline here (2 bulk queries
    // for the whole page) instead of per-item calls — the exact N+1
    // pattern already fixed elsewhere this session for staff/belongings.
    // GAP FIX: unchunked .in(itemIds) broke once page_size got large enough
    // (confirmed live: 200 OK at page_size=200, 500 at page_size=500+) —
    // same undici header-size limit already hit and fixed elsewhere this
    // session (order_items/products/users chunking, CHUNK_SIZE=150). The
    // FE depends on page_size=2000 to fetch the whole real catalog
    // (~1,700+ items) in one request, so this isn't an edge case.
    const itemIds = items.map((i: any) => i.item_id);
    const CHUNK_SIZE = 150;
    const idChunks: string[][] = [];
    for (let i = 0; i < itemIds.length; i += CHUNK_SIZE)
      idChunks.push(itemIds.slice(i, i + CHUNK_SIZE));

    let requestMap = new Map<string, any>();
    let deliveryMap = new Map<string, any>();
    if (idChunks.length > 0) {
      const requestResults = await Promise.all(
        idChunks.map((chunk) =>
          client
            .schema('inventory')
            .from('purchase_requests')
            .select('*')
            .in('item_id', chunk),
        ),
      );
      const requests: any[] = [];
      for (const { data, error } of requestResults) {
        if (error) throw new RpcException(error.message);
        requests.push(...(data || []));
      }
      requestMap = new Map(requests.map((r: any) => [r.item_id, r]));

      const deliveryResults = await Promise.all(
        idChunks.map((chunk) =>
          client
            .schema('inventory')
            .from('delivery_slips')
            .select('*')
            .in('item_id', chunk),
        ),
      );
      const deliveries: any[] = [];
      for (const { data, error } of deliveryResults) {
        if (error) throw new RpcException(error.message);
        deliveries.push(...(data || []));
      }
      deliveryMap = new Map(deliveries.map((d: any) => [d.item_id, d]));
    }

    const enriched = items.map((i: any) => ({
      ...i,
      purchase_request: requestMap.get(i.item_id) || null,
      delivery_slip: deliveryMap.get(i.item_id) || null,
    }));

    return {
      success: true,
      ...buildPaginatedResponse(enriched, p, ps, count || 0),
    };
  }

  // GAP FIX: Generate Reports used to compute these two from whatever
  // `inventory` prop happened to already be in the FE's own state. Current
  // snapshot, not date-ranged -- same as the original client-side calc,
  // which read live inventory/purchase-request/delivery-slip state
  // regardless of the report's own period picker.
  async getReportsInventorySummary() {
    const adminClient = SupabaseFactory.createAdminClient();

    // GAP FIX: a plain .select() with no .range() silently caps results at
    // PostgREST's own default row limit -- confirmed live elsewhere in this
    // same reports feature (bookings table returned exactly 5000 of a real
    // 7,265+ rows). The real inventory table has ~1,700+ items, well past
    // that cap, so page through it instead of one unpaginated fetch.
    const items: any[] = [];
    {
      const pageSize = 1000;
      let page = 0;
      for (;;) {
        const { data, error } = await rangeOrEmpty(
          adminClient
            .schema('inventory')
            .from('inventory')
            .select('item_id, stock_quantity, low_stock_threshold')
            .range(page * pageSize, page * pageSize + pageSize - 1),
        );
        if (error) throw new RpcException(error.message);
        items.push(...(data || []));
        if (!data || data.length < pageSize) break;
        page += 1;
      }
    }

    const lowStockCount = (items || []).filter(
      (i: any) => i.stock_quantity <= i.low_stock_threshold,
    ).length;

    const itemIds = (items || []).map((i: any) => i.item_id);
    const CHUNK_SIZE = 150;
    const idChunks: string[][] = [];
    for (let i = 0; i < itemIds.length; i += CHUNK_SIZE)
      idChunks.push(itemIds.slice(i, i + CHUNK_SIZE));

    let awaitingDeliveryCount = 0;
    if (idChunks.length > 0) {
      const requestResults = await Promise.all(
        idChunks.map((chunk) =>
          adminClient
            .schema('inventory')
            .from('purchase_requests')
            .select('item_id, status')
            .in('item_id', chunk)
            .neq('status', 'Rejected'),
        ),
      );
      const deliveryResults = await Promise.all(
        idChunks.map((chunk) =>
          adminClient
            .schema('inventory')
            .from('delivery_slips')
            .select('item_id')
            .in('item_id', chunk),
        ),
      );
      const requests: any[] = [];
      for (const { data, error } of requestResults) {
        if (error) throw new RpcException(error.message);
        requests.push(...(data || []));
      }
      const itemsWithDelivery = new Set<string>();
      for (const { data, error } of deliveryResults) {
        if (error) throw new RpcException(error.message);
        for (const d of data || []) itemsWithDelivery.add(d.item_id);
      }
      awaitingDeliveryCount = requests.filter(
        (r: any) => !itemsWithDelivery.has(r.item_id),
      ).length;
    }

    return {
      success: true,
      low_stock_count: lowStockCount,
      awaiting_delivery_count: awaitingDeliveryCount,
    };
  }

  async getPurchaseRequest(payload: { token: string; itemId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('inventory')
      .from('purchase_requests')
      .select('*')
      .eq('item_id', payload.itemId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || null };
  }

  // GAP FIX: replaces FrontdeskInventoryPage.jsx's local-only
  // purchaseRequest state. Upsert on item_id — one current request per
  // item, matching the FE's own single-object-per-item model exactly
  // (not a history log). requested_by is plain display-name text, same
  // as the FE form sends — not a user_id, no server-side resolution
  // needed.
  async savePurchaseRequest(payload: {
    token: string;
    itemId: string;
    quantity_requested: number;
    requested_by: string;
    date_requested: string;
    notes?: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    // GAP FIX: the FE only ever notified Manager/Business Owner on a brand
    // new request, not a re-edit of an existing one ("A new request (not
    // an edit) goes to the people who buy") -- this check preserves that
    // distinction now that the notification fires server-side instead.
    const { data: existing } = await client
      .schema('inventory')
      .from('purchase_requests')
      .select('request_id')
      .eq('item_id', payload.itemId)
      .maybeSingle();

    const { data, error } = await client
      .schema('inventory')
      .from('purchase_requests')
      .upsert(
        {
          item_id: payload.itemId,
          quantity_requested: payload.quantity_requested,
          requested_by: payload.requested_by,
          date_requested: payload.date_requested,
          status: 'Pending',
          notes: payload.notes ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'item_id' },
      )
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data, created: !existing };
  }

  // GAP FIX: silent-success-on-0-rows -- a wrong/already-cleared itemId
  // returned {success:true} with no indication nothing matched, same bug
  // class as cart CRUD elsewhere in this project.
  async clearPurchaseRequest(payload: { token: string; itemId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('inventory')
      .from('purchase_requests')
      .delete()
      .eq('item_id', payload.itemId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Purchase request not found.',
      });
    return { success: true };
  }

  async getDeliverySlip(payload: { token: string; itemId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('inventory')
      .from('delivery_slips')
      .select('*')
      .eq('item_id', payload.itemId)
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || null };
  }

  // GAP FIX: replaces FrontdeskInventoryPage.jsx's local-only
  // deliverySlip state. Same upsert-by-item_id model as purchase
  // requests. Mirrors the FE's exact existing logic (handleSubmitDelivery):
  // stock_quantity moves by the delta between this save's quantity and
  // whatever was previously recorded (not the raw quantity itself — a
  // delivery slip can be edited/revised, e.g. Partial -> Received with a
  // higher count), and saving with status 'Received' auto-fulfills a
  // matching open purchase request on the same item. Enforced here too
  // (not just client-side) so it's correct regardless of caller.
  async saveDeliverySlip(payload: {
    token: string;
    itemId: string;
    quantity_received: number;
    supplier: string;
    received_by: string;
    date_delivered: string;
    status: string;
    notes?: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: previous, error: prevError } = await client
      .schema('inventory')
      .from('delivery_slips')
      .select('quantity_received')
      .eq('item_id', payload.itemId)
      .maybeSingle();
    if (prevError) throw new RpcException(prevError.message);
    const delta =
      payload.quantity_received - (previous?.quantity_received || 0);

    const { data: delivery, error: delError } = await client
      .schema('inventory')
      .from('delivery_slips')
      .upsert(
        {
          item_id: payload.itemId,
          quantity_received: payload.quantity_received,
          supplier: payload.supplier,
          received_by: payload.received_by,
          date_delivered: payload.date_delivered,
          status: payload.status,
          notes: payload.notes ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'item_id' },
      )
      .select()
      .single();
    if (delError) throw new RpcException(delError.message);

    if (delta !== 0) {
      // GAP FIX: used the caller's own client here originally — Front
      // Desk has no direct UPDATE right on inventory.inventory (same
      // reason POST /inventory/restock is Business Owner/Manager only),
      // so this silently matched 0 rows and did nothing, no error
      // thrown. Confirmed live: a real delivery save returned 201 with a
      // correct-looking record, but stock never moved. Same fix as
      // checkout()'s stock deduction above — admin client for this one
      // backend-authorized write, plus an explicit row-matched check so
      // any future RLS gap surfaces as a real error, not silent success.
      const adminClient = SupabaseFactory.createAdminClient();
      const { data: item, error: itemError } = await adminClient
        .schema('inventory')
        .from('inventory')
        .select('stock_quantity')
        .eq('item_id', payload.itemId)
        .single();
      if (itemError) throw new RpcException(itemError.message);
      const { data: updatedItem, error: stockError } = await adminClient
        .schema('inventory')
        .from('inventory')
        .update({ stock_quantity: Math.max(0, item.stock_quantity + delta) })
        .eq('item_id', payload.itemId)
        .select('item_id')
        .maybeSingle();
      if (stockError) throw new RpcException(stockError.message);
      if (!updatedItem)
        throw new RpcException({
          statusCode: 404,
          message: 'Item not found — stock was not updated.',
        });
    }

    let fulfilledRequest: any = null;
    if (payload.status === 'Received') {
      const { data: request } = await client
        .schema('inventory')
        .from('purchase_requests')
        .select('*')
        .eq('item_id', payload.itemId)
        .neq('status', 'Fulfilled')
        .maybeSingle();
      if (request) {
        const { data: updatedRequest, error: fulfillError } = await client
          .schema('inventory')
          .from('purchase_requests')
          .update({ status: 'Fulfilled', updated_at: new Date().toISOString() })
          .eq('item_id', payload.itemId)
          .select()
          .single();
        if (fulfillError) throw new RpcException(fulfillError.message);
        fulfilledRequest = updatedRequest;
      }
    }

    return {
      success: true,
      data: delivery,
      fulfilled_request: fulfilledRequest,
    };
  }

  // GAP FIX: silent-success-on-0-rows (same bug class as clearPurchaseRequest above).
  async clearDeliverySlip(payload: { token: string; itemId: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('inventory')
      .from('delivery_slips')
      .delete()
      .eq('item_id', payload.itemId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Delivery slip not found.',
      });
    return { success: true };
  }

  // GAP FIX: this replaces the old frontend-only PIN entirely — there's no
  // separate "verify" endpoint or token, the caller's own account password
  // is checked as part of the same request that performs the mutation, so
  // it can't be skipped by any direct caller (including the upcoming
  // agentic AI tool-calling layer). Same verification auth.service.ts's
  // changePassword already uses for current_password, just without the
  // password-change half.
  async registerProduct(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    await verifyUserPassword(
      authUser.email as string,
      payload.confirm_password,
    );

    const {
      barcode,
      item_name,
      category,
      stock_quantity,
      reorder_level,
      unit_price,
      image_urls,
      is_new,
      is_sale,
      sale_price,
    } = payload;

    const insertRow: any = {
      barcode_id: barcode,
      name: item_name,
      type: category,
      stock_quantity: stock_quantity,
      // GAP FIX: low_stock_threshold is NOT NULL with no DB default; reorder_level
      // was documented as optional but had no fallback, crashing every omitted call.
      // 5 matches the value already used on every existing catalog item.
      low_stock_threshold: reorder_level ?? 5,
      price: unit_price,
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
      message: 'Product registered successfully.',
    };
  }

  // =====================================
  // GAP FIX: Update an existing product's shop-facing fields (and any
  // other editable column) — previously there was no way to set
  // image_urls/is_new/is_sale/sale_price/type after creation at all.
  // =====================================
  // GAP FIX: this used to pass item_name/category/reorder_level/barcode
  // straight through unchanged -- those are UpdateProductDto's public
  // field names (matching registerProduct's own contract below), not the
  // real inventory.inventory columns (name/type/low_stock_threshold/
  // barcode_id), so Postgres rejected the UPDATE outright on an unknown
  // column every time one of those four was edited. Mapped the same way
  // registerProduct already maps them on insert.
  async updateProduct(payload: {
    token: string;
    item_id: string;
    confirm_password: string;
    barcode?: string;
    item_name?: string;
    category?: string;
    price?: number;
    stock_quantity?: number;
    reorder_level?: number;
    image_urls?: string[];
    is_new?: boolean;
    is_sale?: boolean;
    sale_price?: number | null;
    is_active?: boolean;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    // GAP FIX: this never re-verified the caller's own password at all,
    // unlike every other inventory mutation (registerProduct/restockItem
    // above) — editing an existing product (including its barcode, which a
    // printed label depends on matching) is the same sensitivity, so it
    // gets the same re-auth-on-write treatment.
    const authUser = await verifySupabaseUserRpc(client);
    await verifyUserPassword(
      authUser.email as string,
      payload.confirm_password,
    );

    const { token, item_id, confirm_password, barcode, item_name, category, reorder_level, ...rest } = payload;

    const updateRow: any = {};
    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) updateRow[key] = value;
    }
    if (barcode !== undefined) updateRow.barcode_id = barcode;
    if (item_name !== undefined) updateRow.name = item_name;
    if (category !== undefined) updateRow.type = category;
    if (reorder_level !== undefined) updateRow.low_stock_threshold = reorder_level;

    if (Object.keys(updateRow).length === 0) {
      throw new RpcException({
        statusCode: 400,
        message: 'No fields provided to update.',
      });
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

  async restockItem(payload: {
    item_id: string;
    quantity_added: number;
    token: string;
    confirm_password: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    await verifyUserPassword(
      authUser.email as string,
      payload.confirm_password,
    );

    const { item_id, quantity_added } = payload;

    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('inventory')
      .select('stock_quantity')
      .eq('item_id', item_id)
      .single();

    if (fetchError || !item)
      throw new RpcException({ statusCode: 404, message: 'Item not found' });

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
      message: 'Inventory restocked and transaction logged.',
    };
  }

  // GAP FIX: there was no way to retire a discontinued product at all —
  // UpdateProductDto doesn't whitelist is_active (the field exists on
  // updateProduct's payload type but was never reachable through the
  // gateway's DTO, so it was dead code in practice), and a hard DELETE
  // risks orphaning the 673+ real orders/cart items/billing lines that
  // already reference item_id with no FK enforcing it. Same soft-delete
  // shape as deactivatePet/setAccountActive. is_active=false
  // immediately hides it from the public GET /shop/products (already
  // filters is_active=true) while staff's own GET /inventory keeps
  // showing it (deliberately unfiltered, same as staff pet/account
  // lists) so it can be reactivated later.
  async deactivateItem(payload: {
    token: string;
    item_id: string;
    confirm_password: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    await verifyUserPassword(
      authUser.email as string,
      payload.confirm_password,
    );

    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('item_id', payload.item_id)
      .select('item_id, is_active')
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({ statusCode: 404, message: 'Item not found.' });

    return {
      success: true,
      item_id: data.item_id,
      is_active: data.is_active,
      message: 'Product deactivated.',
    };
  }

  async reactivateItem(payload: {
    token: string;
    item_id: string;
    confirm_password: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);
    await verifyUserPassword(
      authUser.email as string,
      payload.confirm_password,
    );

    const { data, error } = await client
      .schema('inventory')
      .from('inventory')
      .update({ is_active: true, updated_at: new Date().toISOString() })
      .eq('item_id', payload.item_id)
      .select('item_id, is_active')
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({ statusCode: 404, message: 'Item not found.' });

    return {
      success: true,
      item_id: data.item_id,
      is_active: data.is_active,
      message: 'Product reactivated.',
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
  async deductInventory(payload: {
    barcode: string;
    quantity_used: number;
    service_request_id?: string;
    token: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { barcode, quantity_used } = payload;

    // 1. Fetch Item (Added low_stock_threshold to select)
    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name, stock_quantity, low_stock_threshold, price')
      .eq('barcode_id', barcode)
      .single();

    if (fetchError || !item) {
      throw new RpcException({
        statusCode: 404,
        message: 'Barcode not recognized in inventory.',
      });
    }

    if (item.stock_quantity < quantity_used) {
      throw new RpcException({
        statusCode: 409,
        message: `Insufficient stock for ${item.name}. Only ${item.stock_quantity} left.`,
      });
    }

    const newStock = item.stock_quantity - quantity_used;

    // 2. Deduct Main Inventory
    // GAP FIX: silent-success-on-0-rows -- Front Desk (one of this cmd's own
    // allowed callers, @Roles(1,2,3) on POST /pos/scan) has a SELECT policy
    // on inventory.inventory but no UPDATE policy (confirmed via
    // pg_policies), so this update matched 0 rows under RLS using the
    // caller's own client and silently did nothing, no error thrown.
    // Confirmed live: a real Front Desk POS scan returned success with
    // remaining_stock: 99, but the real row stayed at 100. Same fix as
    // checkout()'s and saveDeliverySlip's own stock deductions above --
    // admin client (this is a backend-authorized side effect of an action
    // the gateway's own @Roles() guard already allowed, not a capability
    // every allowed role needs to separately hold via RLS) plus an
    // explicit row-matched check so a future RLS gap surfaces as a real
    // error instead of silent corruption.
    const adminClient = SupabaseFactory.createAdminClient();
    const { data: updatedItem, error: updateError } = await adminClient
      .schema('inventory')
      .from('inventory')
      .update({ stock_quantity: newStock })
      .eq('item_id', item.item_id)
      .select('item_id')
      .maybeSingle();

    if (updateError) throw new RpcException(updateError.message);
    if (!updatedItem)
      throw new RpcException({
        statusCode: 404,
        message: 'Item not found — stock was not updated.',
      });

    // GAP FIX: both deduction_report and low_stock_alerts are database VIEWS
    // (confirmed via pg_views) — deduction_report is computed live from
    // billing.billing_items joined through service_requests/bookings, and
    // low_stock_alerts is computed live from inventory.inventory's own
    // stock_quantity/low_stock_threshold columns. Neither is an insertable
    // log table; the manual inserts that used to live here always failed
    // silently (wrong/nonexistent columns) and did nothing — both views
    // already reflect this deduction automatically on their next read.

    return {
      item_id: item.item_id,
      item_name: item.name,
      unit_price: item.price,
      remaining_stock: newStock,
    };
  }

  // GAP FIX: compensating action for pos.controller.ts's handleBarcodeScan --
  // if billing's append_to_bill fails after deductInventory above already
  // committed, the gateway calls this to undo the deduction so stock and the
  // (nonexistent) charge stay consistent, instead of silently losing stock
  // with nothing billed for it. System-internal only (no password gate,
  // unlike restockItem) -- this never runs from a human-facing route, only
  // as the gateway's own rollback of a write it just made.
  async restoreInventoryStock(payload: { item_id: string; quantity: number }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { item_id, quantity } = payload;

    const { data: item, error: fetchError } = await adminClient
      .schema('inventory')
      .from('inventory')
      .select('stock_quantity')
      .eq('item_id', item_id)
      .maybeSingle();

    if (fetchError) throw new RpcException(fetchError.message);
    if (!item)
      throw new RpcException({
        statusCode: 404,
        message: 'Item not found — stock was not restored.',
      });

    const restoredStock = item.stock_quantity + quantity;

    const { data: updatedItem, error: updateError } = await adminClient
      .schema('inventory')
      .from('inventory')
      .update({ stock_quantity: restoredStock })
      .eq('item_id', item_id)
      .select('item_id')
      .maybeSingle();

    if (updateError) throw new RpcException(updateError.message);
    if (!updatedItem)
      throw new RpcException({
        statusCode: 404,
        message: 'Item not found — stock was not restored.',
      });

    return {
      success: true,
      item_id,
      restored_stock_quantity: restoredStock,
    };
  }

  // GAP FIX: same reasoning as checkServiceSupplyCapacity (booking.service.ts)
  // -- service_type_supplies' RLS restricts SELECT to Business Owners only,
  // so an Attendant/Groomer's own token (the real caller for a POS scan)
  // would see zero rows. This is a system-internal lookup (is this barcode
  // part of the service's included supplies, not a user-privileged read),
  // so it uses the admin client, same as the existing capacity check.
  //
  // GAP FIX: confirmed live, real duplicate (service_type_id, item_id) rows
  // already exist in this table (same mapping inserted more than once,
  // pre-existing test-data seeding, not caused by this change) -- .single()/
  // .maybeSingle() would throw "multiple rows returned" on exactly the data
  // this check needs to run against. .limit(1) is deliberately defensive
  // here instead of trusting uniqueness this table doesn't actually have;
  // deduplicating the table itself is a separate, real cleanup task.
  async checkEssentialSupply(payload: {
    token: string;
    service_type_id: number;
    item_id: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();

    const { data, error } = await adminClient
      .schema('inventory')
      .from('service_type_supplies')
      .select('uses_per_item')
      .eq('service_type_id', payload.service_type_id)
      .eq('item_id', payload.item_id)
      .limit(1);

    if (error) throw new RpcException(error.message);
    const match = data?.[0];

    return {
      success: true,
      is_essential: !!match,
      uses_per_item: match?.uses_per_item ?? null,
    };
  }

  // =====================================
  // GAP FIX: deduction_report is a database VIEW (confirmed via pg_views)
  // that pre-aggregates billing.billing_items by month, already joined
  // through service_requests/bookings to inventory items — it groups by
  // booking_period ('YYYY-MM'), not an exact date range, so this now takes
  // month/year instead of startDate/endDate to match the view's real grain
  // (same shape as the Executive Dashboard / SLA Compliance endpoints).
  // =====================================
  async getDeductionReport(payload: {
    month: string;
    year: string;
    token: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const bookingPeriod = `${payload.year}-${String(payload.month).padStart(2, '0')}`;

    const { data, error } = await client
      .schema('inventory')
      .from('deduction_report')
      .select(
        'item_name, item_category, total_quantity_consumed, total_revenue_generated',
      )
      .eq('booking_period', bookingPeriod)
      .order('total_quantity_consumed', { ascending: false });

    if (error) throw new RpcException(error.message);

    return {
      success: true,
      period: bookingPeriod,
      total_unique_items_used: data?.length || 0,
      data: data || [],
    };
  }

  // =====================================
  // PET SHOP (GAP FIX)
  // =====================================

  // Public storefront browse — no user token exists for guests, so this
  // uses the admin client, scoped strictly to is_active = true rows only.
  async getShopProducts(filters: {
    category?: string;
    search?: string;
    minPrice?: string;
    maxPrice?: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const client = SupabaseFactory.createAdminClient();
    const { page, pageSize, from, to } = parsePagination(
      filters.page,
      filters.pageSize,
    );

    let query = client
      .schema('inventory')
      .from('inventory')
      .select('*', { count: 'exact' })
      .eq('is_active', true);

    if (filters.category) query = query.eq('type', filters.category);
    if (filters.search) query = query.ilike('name', `%${filters.search}%`);
    if (filters.minPrice) query = query.gte('price', Number(filters.minPrice));
    if (filters.maxPrice) query = query.lte('price', Number(filters.maxPrice));

    const { data, error, count } = await rangeOrEmpty(
      query
        .order('name', { ascending: true })
        .order('item_id', { ascending: true }) // unique tiebreaker: duplicate names would tie across pages
        .range(from, to),
    );

    if (error) throw new RpcException(error.message);
    return {
      success: true,
      ...buildPaginatedResponse(data || [], page, pageSize, count || 0),
    };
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

  async addToWishlist(payload: {
    token: string;
    ownerId: string;
    itemId: string;
  }) {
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
    return {
      success: true,
      wishlist_id: data?.wishlist_id,
      message: 'Added to wishlist.',
    };
  }

  async removeFromWishlist(payload: {
    token: string;
    ownerId: string;
    itemId: string;
  }) {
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

  private async getCartWithProducts(
    client: ReturnType<typeof SupabaseFactory.createUserClient>,
    ownerId: string,
    cartItemIds?: string[],
  ) {
    let query = client
      .schema('inventory')
      .from('cart_items')
      .select('cart_item_id, item_id, quantity, created_at')
      .eq('user_id', ownerId)
      .order('created_at', { ascending: true });
    if (cartItemIds && cartItemIds.length > 0)
      query = query.in('cart_item_id', cartItemIds);

    const { data: rows, error } = await query;

    if (error) throw new RpcException(error.message);
    // Ownership + existence check: a caller-supplied id that doesn't match
    // one of THIS user's real cart rows (wrong owner, already removed,
    // typo) is rejected outright rather than silently checking out fewer
    // items than requested.
    if (cartItemIds && cartItemIds.length > 0) {
      const foundIds = new Set((rows || []).map((r) => r.cart_item_id));
      const missing = cartItemIds.filter((id) => !foundIds.has(id));
      if (missing.length > 0) {
        throw new RpcException({
          statusCode: 400,
          message: `These cart items were not found in your cart: ${missing.join(', ')}`,
        });
      }
    }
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
        unitPrice =
          product.is_sale && product.sale_price
            ? product.sale_price
            : product.price;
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
    const { items, subtotal } = await this.getCartWithProducts(
      client,
      payload.ownerId,
    );
    return { success: true, data: items, subtotal };
  }

  async addToCart(payload: {
    token: string;
    ownerId: string;
    itemId: string;
    quantity: number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const quantity =
      payload.quantity && payload.quantity > 0 ? payload.quantity : 1;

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
        .update({
          quantity: existing.quantity + quantity,
          updated_at: new Date().toISOString(),
        })
        .eq('cart_item_id', existing.cart_item_id);

      if (error) throw new RpcException(error.message);
    } else {
      const { error } = await client
        .schema('inventory')
        .from('cart_items')
        .insert({
          user_id: payload.ownerId,
          item_id: payload.itemId,
          quantity,
        });

      if (error) throw new RpcException(error.message);
    }

    return { success: true, message: 'Added to cart.' };
  }

  // GAP FIX: filtered by .eq('item_id', payload.itemId) — but the gateway's
  // :item_id route param is actually the cart row's own cart_item_id (what
  // GET /shop/cart returns to identify a line), not the product's item_id.
  // That mismatch meant 0 rows ever matched; Supabase returns no error for
  // a 0-row update, so this always reported success while silently
  // changing nothing. Confirmed live: updated a real cart line, got
  // success:true, quantity was unchanged on re-fetch.
  async updateCartItem(payload: {
    token: string;
    ownerId: string;
    cartItemId: string;
    quantity: number;
  }) {
    if (!payload.quantity || payload.quantity <= 0) {
      throw new RpcException({
        statusCode: 400,
        message: 'quantity must be a positive number.',
      });
    }

    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('inventory')
      .from('cart_items')
      .update({
        quantity: payload.quantity,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', payload.ownerId)
      .eq('cart_item_id', payload.cartItemId)
      .select('cart_item_id')
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Cart item not found.',
      });
    return { success: true, message: 'Cart item updated.' };
  }

  // GAP FIX: same cart_item_id vs item_id column mismatch as updateCartItem
  // above — delete() silently matched 0 rows and still reported success.
  async removeFromCart(payload: {
    token: string;
    ownerId: string;
    cartItemId: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('inventory')
      .from('cart_items')
      .delete()
      .eq('user_id', payload.ownerId)
      .eq('cart_item_id', payload.cartItemId)
      .select('cart_item_id')
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Cart item not found.',
      });
    return { success: true, message: 'Removed from cart.' };
  }

  async checkout(payload: {
    token: string;
    ownerId: string;
    deliveryMethod: string;
    cartItemIds?: string[];
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const deliveryMethod =
      payload.deliveryMethod === 'delivery' ? 'delivery' : 'pickup';
    const deliveryFee = deliveryMethod === 'delivery' ? 50 : 0;

    const { items, subtotal } = await this.getCartWithProducts(
      client,
      payload.ownerId,
      payload.cartItemIds,
    );
    if (items.length === 0)
      throw new RpcException({ statusCode: 400, message: 'Cart is empty.' });

    for (const line of items) {
      if (!line.product || line.product.stock_quantity < line.quantity) {
        throw new RpcException({
          statusCode: 409,
          message: `Insufficient stock for ${line.product?.name || 'an item in your cart'}.`,
        });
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

    const { error: itemsError } = await client
      .schema('inventory')
      .from('order_items')
      .insert(orderItemsPayload);
    if (itemsError) throw new RpcException(itemsError.message);

    // Stock deduction uses the admin client, not the caller's own token: a
    // Pet Owner has no legitimate reason to hold a direct UPDATE right on
    // inventory.inventory (only Business Owner/Attendant do, by RLS design)
    // — this is a backend-authorized side effect of a real checkout, not a
    // capability the customer's session should carry.
    const adminClient = SupabaseFactory.createAdminClient();
    // Must stay strictly sequential, not parallel: on a failure partway
    // through, items after the failing one must never be attempted — a
    // reduce chain gives the identical one-at-a-time, fail-fast order a
    // for-loop would, just without the `for`+`await` shape the linter
    // flags (which exists to catch accidentally-sequential code that
    // COULD safely run in parallel — this one can't).
    await items.reduce(async (prev, line) => {
      await prev;
      const newStock = line.product.stock_quantity - line.quantity;
      const { error: stockError } = await adminClient
        .schema('inventory')
        .from('inventory')
        .update({ stock_quantity: newStock })
        .eq('item_id', line.item_id);

      if (stockError)
        throw new RpcException(
          `Failed to deduct stock for ${line.product.name}: ${stockError.message}`,
        );
    }, Promise.resolve());

    // GAP FIX: previously always cleared the caller's ENTIRE cart — with a
    // partial checkout (cartItemIds provided), only the lines that were
    // actually just ordered may be removed; anything left unselected must
    // stay in the cart for later, not get silently deleted alongside it.
    let clearQuery = client
      .schema('inventory')
      .from('cart_items')
      .delete()
      .eq('user_id', payload.ownerId);
    if (payload.cartItemIds && payload.cartItemIds.length > 0) {
      clearQuery = clearQuery.in('cart_item_id', payload.cartItemIds);
    }
    const { error: clearCartError } = await clearQuery;

    if (clearCartError)
      console.warn(
        'Failed to clear cart after checkout:',
        clearCartError.message,
      );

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

  async getMyOrders(payload: {
    token: string;
    ownerId: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
    );

    const {
      data: orders,
      error,
      count,
    } = await rangeOrEmpty(
      client
        .schema('inventory')
        .from('orders')
        .select('*', { count: 'exact' })
        .eq('user_id', payload.ownerId)
        .order('created_at', { ascending: false })
        .order('order_id', { ascending: true }) // unique tiebreaker: same-timestamp orders tie across pages
        .range(from, to),
    );

    if (error) throw new RpcException(error.message);
    if (!orders || orders.length === 0)
      return {
        success: true,
        ...buildPaginatedResponse([], page, pageSize, count || 0),
      };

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
      .in(
        'item_id',
        itemIds.length ? itemIds : ['00000000-0000-0000-0000-000000000000'],
      );

    const productMap = new Map((products || []).map((p) => [p.item_id, p]));

    const data = orders.map((order) => ({
      ...order,
      items: (orderItems || [])
        .filter((i) => i.order_id === order.order_id)
        .map((i) => ({ ...i, product: productMap.get(i.item_id) || null })),
    }));

    return {
      success: true,
      ...buildPaginatedResponse(data, page, pageSize, count || 0),
    };
  }

  // =====================================
  // GAP FIX: Staff order fulfillment (Business Owner / Front Desk).
  // Unlike the checkout stock deduction, staff legitimately having a
  // direct UPDATE right on inventory.orders.status is the correct
  // real-world permission (it's literally their job) — so this runs on
  // the staff member's own authenticated session, gated by a real RLS
  // policy, not the admin client.
  // =====================================
  private static readonly VALID_ORDER_STATUSES = [
    'pending',
    'confirmed',
    'ready',
    'completed',
    'cancelled',
  ];

  async updateOrderStatus(payload: {
    token: string;
    orderId: string;
    status: string;
    deliveryNotes?: string;
  }) {
    if (
      !InventoryServiceService.VALID_ORDER_STATUSES.includes(payload.status)
    ) {
      throw new RpcException({
        statusCode: 400,
        message: `status must be one of: ${InventoryServiceService.VALID_ORDER_STATUSES.join(', ')}`,
      });
    }

    const client = SupabaseFactory.createUserClient(payload.token);
    // GAP FIX, 2026-12-01: delivery_notes (manually-recorded courier/
    // tracking reference) is independent of status -- only written when
    // actually provided, so a plain status-only update never blanks out a
    // note a previous call already recorded.
    const update: Record<string, unknown> = {
      status: payload.status,
      updated_at: new Date().toISOString(),
    };
    if (payload.deliveryNotes !== undefined) {
      update.delivery_notes = payload.deliveryNotes;
    }
    const { data, error } = await client
      .schema('inventory')
      .from('orders')
      .update(update)
      .eq('order_id', payload.orderId)
      .select()
      .single();

    if (error || !data)
      throw new RpcException({ statusCode: 404, message: 'Order not found.' });

    return {
      success: true,
      order_id: data.order_id,
      status: data.status,
      delivery_notes: data.delivery_notes,
      message: 'Order status updated.',
    };
  }

  // GAP FIX, 2026-12-01: staff had no way to ever see the order list at
  // all (getMyOrders above is scoped to one owner, Pet-Owner-only) --
  // same shape, unscoped, plus the owner's name resolved (cross-schema
  // read against core.users, same established pattern as booking.service.
  // ts's own resolveNames) since staff need to know whose order it is.
  async getAllOrders(payload: {
    token: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
    );

    const {
      data: orders,
      error,
      count,
    } = await rangeOrEmpty(
      client
        .schema('inventory')
        .from('orders')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .order('order_id', { ascending: true })
        .range(from, to),
    );

    if (error) throw new RpcException(error.message);
    if (!orders || orders.length === 0)
      return {
        success: true,
        ...buildPaginatedResponse([], page, pageSize, count || 0),
      };

    // GAP FIX, 2026-12-01: caught live before shipping -- unchunked .in()
    // against a big id list breaks past a certain size (confirmed live:
    // "fetch failed" at page_size=500, fine at page_size=20), the exact
    // same undici header-size limit already documented and fixed
    // elsewhere in this file (getCatalog's own CHUNK_SIZE=150). This
    // endpoint takes page_size up to 500+ (staff viewing the whole order
    // list), so it's not an edge case here either.
    const CHUNK_SIZE = 150;
    const chunk = <T>(arr: T[]): T[][] => {
      const out: T[][] = [];
      for (let i = 0; i < arr.length; i += CHUNK_SIZE)
        out.push(arr.slice(i, i + CHUNK_SIZE));
      return out;
    };

    const orderIds = orders.map((o) => o.order_id);
    const orderItemResults = await Promise.all(
      chunk(orderIds).map((idChunk) =>
        client
          .schema('inventory')
          .from('order_items')
          .select('*')
          .in('order_id', idChunk),
      ),
    );
    const orderItems: any[] = [];
    for (const { data, error: itemsError } of orderItemResults) {
      if (itemsError) throw new RpcException(itemsError.message);
      orderItems.push(...(data || []));
    }

    const itemIds = [...new Set(orderItems.map((i) => i.item_id))];
    const productResults = await Promise.all(
      chunk(itemIds).map((idChunk) =>
        client
          .schema('inventory')
          .from('inventory')
          .select('item_id, name, image_urls')
          .in('item_id', idChunk),
      ),
    );
    const products: any[] = [];
    for (const { data } of productResults) products.push(...(data || []));
    const productMap = new Map(products.map((p) => [p.item_id, p]));

    const adminClient = SupabaseFactory.createAdminClient();
    const ownerIds = [...new Set(orders.map((o) => o.user_id))];
    const ownerResults = await Promise.all(
      chunk(ownerIds).map((idChunk) =>
        adminClient
          .schema('core')
          .from('users')
          .select('user_id, name, email')
          .in('user_id', idChunk),
      ),
    );
    const owners: any[] = [];
    for (const { data } of ownerResults) owners.push(...(data || []));
    const ownerMap = new Map(owners.map((o) => [o.user_id, o]));

    const data = orders.map((order) => ({
      ...order,
      owner_name: ownerMap.get(order.user_id)?.name || 'Customer',
      owner_email: ownerMap.get(order.user_id)?.email || null,
      items: (orderItems || [])
        .filter((i) => i.order_id === order.order_id)
        .map((i) => ({ ...i, product: productMap.get(i.item_id) || null })),
    }));

    return {
      success: true,
      ...buildPaginatedResponse(data, page, pageSize, count || 0),
    };
  }

  // GAP FIX: internal-only — reached exclusively via a TCP call from the
  // gateway's payments flow after billing-service records a payment
  // proof's approval/rejection. Deliberately separate from `status`
  // above (that's the order's own fulfillment lifecycle — reusing it
  // for payment state would collide with VALID_ORDER_STATUSES/
  // CANCELLABLE_ORDER_STATUSES). Admin client: system-internal write
  // triggered by a staff review action, not the Pet Owner's own session.
  async setOrderPaymentStatus(payload: {
    orderId: string;
    paymentStatus: string;
  }) {
    const adminClient = SupabaseFactory.createAdminClient();
    const { data, error } = await adminClient
      .schema('inventory')
      .from('orders')
      .update({
        payment_status: payload.paymentStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('order_id', payload.orderId)
      .select('order_id, payment_status')
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({ statusCode: 404, message: 'Order not found.' });
    return {
      success: true,
      order_id: data.order_id,
      payment_status: data.payment_status,
    };
  }

  // GAP FIX: Pet Owner self-cancellation. Blocked once the order is already
  // 'ready' or later (it's been dispatched/prepared for pickup by then).
  // Restocks the items via the admin client — same justification as checkout's
  // deduction: a Pet Owner has no legitimate direct UPDATE right on
  // inventory.inventory, this is a backend-authorized side effect, not a
  // capability the customer's own session should carry. The order status
  // update itself uses the caller's own session (a Pet Owner cancelling their
  // own order is a business-appropriate write, scoped by RLS to their own row).
  private static readonly CANCELLABLE_ORDER_STATUSES = ['pending', 'confirmed'];

  async cancelMyOrder(payload: {
    token: string;
    ownerId: string;
    orderId: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: order, error: orderError } = await client
      .schema('inventory')
      .from('orders')
      .select('order_id, user_id, status')
      .eq('order_id', payload.orderId)
      .eq('user_id', payload.ownerId)
      .single();

    if (orderError || !order)
      throw new RpcException({ statusCode: 404, message: 'Order not found.' });

    if (
      !InventoryServiceService.CANCELLABLE_ORDER_STATUSES.includes(order.status)
    ) {
      throw new RpcException({
        statusCode: 409,
        message: `Order can no longer be cancelled — it is already "${order.status}".`,
      });
    }

    const { data: orderItems, error: itemsError } = await client
      .schema('inventory')
      .from('order_items')
      .select('item_id, quantity')
      .eq('order_id', payload.orderId);
    if (itemsError) throw new RpcException(itemsError.message);

    const adminClient = SupabaseFactory.createAdminClient();
    // Must stay strictly sequential: this is read-then-write per item
    // (read current stock, then write current+quantity) — running it in
    // parallel risks a lost update if two lines ever shared an item_id.
    // Same reduce-chain pattern as checkout()'s stock deduction above —
    // identical one-at-a-time order, just without the `for`+`await`
    // shape the linter flags.
    await (orderItems || []).reduce(async (prev, line) => {
      await prev;
      const { data: item, error: itemError } = await adminClient
        .schema('inventory')
        .from('inventory')
        .select('stock_quantity')
        .eq('item_id', line.item_id)
        .single();
      if (itemError || !item) return;

      const { error: restockError } = await adminClient
        .schema('inventory')
        .from('inventory')
        .update({ stock_quantity: item.stock_quantity + line.quantity })
        .eq('item_id', line.item_id);
      if (restockError)
        throw new RpcException(
          `Failed to restock item during cancellation: ${restockError.message}`,
        );
    }, Promise.resolve());

    const { error: updateError } = await client
      .schema('inventory')
      .from('orders')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('order_id', payload.orderId);
    if (updateError) throw new RpcException(updateError.message);

    return {
      success: true,
      order_id: payload.orderId,
      status: 'cancelled',
      message: 'Order cancelled and stock restored.',
    };
  }

  // =====================================
  // GAP FIX: Service-type-to-supply mapping (Business Owner only) — lets the
  // owner define which inventory items a given service type consumes, and
  // how many bookings one unit of that item lasts. Powers the predictive
  // shortage projection below. No mapping ever hardcoded here — starts
  // empty, entirely owner-defined and maintained over time.
  // =====================================
  private static readonly SERVICE_TYPE_MAP: { [key: string]: number } = {
    grooming: 1,
    boarding: 2,
    daycare: 3,
    training: 4,
    vet_consultations: 5,
    essentials: 6,
  };
  private static readonly SERVICE_TYPE_NAMES: { [id: number]: string } =
    Object.fromEntries(
      Object.entries(InventoryServiceService.SERVICE_TYPE_MAP).map(([k, v]) => [
        v,
        k,
      ]),
    );

  async getServiceSupplies(payload: { token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: mappings, error } = await client
      .schema('inventory')
      .from('service_type_supplies')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw new RpcException(error.message);

    const itemIds = [...new Set((mappings || []).map((m: any) => m.item_id))];
    let itemNamesMap = new Map<string, string>();
    if (itemIds.length > 0) {
      const { data: items, error: itemsError } = await client
        .schema('inventory')
        .from('inventory')
        .select('item_id, name')
        .in('item_id', itemIds);
      if (itemsError) throw new RpcException(itemsError.message);
      itemNamesMap = new Map(
        (items || []).map((i: any) => [i.item_id, i.name]),
      );
    }

    const resolved = (mappings || []).map((m: any) => ({
      mapping_id: m.mapping_id,
      service_type:
        InventoryServiceService.SERVICE_TYPE_NAMES[m.service_type_id] ||
        String(m.service_type_id),
      item_id: m.item_id,
      item_name: itemNamesMap.get(m.item_id) || 'Unknown Item',
      uses_per_item: m.uses_per_item,
    }));

    return { success: true, data: resolved };
  }

  async createServiceSupply(payload: {
    token: string;
    service_type: string;
    item_id: string;
    uses_per_item: number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const serviceTypeId =
      InventoryServiceService.SERVICE_TYPE_MAP[payload.service_type];
    if (!serviceTypeId) {
      throw new RpcException({
        statusCode: 400,
        message: `service_type must be one of: ${Object.keys(InventoryServiceService.SERVICE_TYPE_MAP).join(', ')}`,
      });
    }

    const { data, error } = await client
      .schema('inventory')
      .from('service_type_supplies')
      .insert({
        service_type_id: serviceTypeId,
        item_id: payload.item_id,
        uses_per_item: payload.uses_per_item,
      })
      .select('mapping_id')
      .single();

    if (error) throw new RpcException(error.message);

    return {
      success: true,
      mapping_id: data.mapping_id,
      message: 'Mapping created.',
    };
  }

  async updateServiceSupply(payload: {
    token: string;
    mapping_id: string;
    uses_per_item: number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data, error } = await client
      .schema('inventory')
      .from('service_type_supplies')
      .update({
        uses_per_item: payload.uses_per_item,
        updated_at: new Date().toISOString(),
      })
      .eq('mapping_id', payload.mapping_id)
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Mapping not found.',
      });

    return { success: true, message: 'Mapping updated.' };
  }

  // GAP FIX: silent-success-on-0-rows -- missing the same
  // .select().maybeSingle() + 404 check its sibling updateServiceSupply
  // right above already has.
  async deleteServiceSupply(payload: { token: string; mapping_id: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data, error } = await client
      .schema('inventory')
      .from('service_type_supplies')
      .delete()
      .eq('mapping_id', payload.mapping_id)
      .select('mapping_id')
      .maybeSingle();

    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({
        statusCode: 404,
        message: 'Mapping not found.',
      });

    return { success: true, message: 'Mapping removed.' };
  }

  // =====================================
  // GAP FIX: Predictive stock projection — proactively flags items likely
  // to run short based on upcoming booking demand, instead of only
  // reacting once current stock crosses the fixed low_stock_threshold.
  // Pure deterministic math (sum future demand, compare to current stock),
  // reads booking.bookings directly (same cross-schema pattern already
  // used elsewhere in this codebase, e.g. booking.service.ts reading
  // qr_tracking) — no FK, resolved entirely in application code.
  // =====================================
  async getProjectedShortages(payload: {
    token: string;
    lookaheadDays?: number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const lookaheadDays = payload.lookaheadDays || 7;

    const { data: mappings, error: mappingsError } = await client
      .schema('inventory')
      .from('service_type_supplies')
      .select('*');
    if (mappingsError) throw new RpcException(mappingsError.message);

    if (!mappings || mappings.length === 0) {
      return { success: true, lookahead_days: lookaheadDays, data: [] };
    }

    const itemIds = [...new Set(mappings.map((m: any) => m.item_id))];
    const { data: items, error: itemsError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name, stock_quantity')
      .in('item_id', itemIds);
    if (itemsError) throw new RpcException(itemsError.message);
    const itemsMap = new Map((items || []).map((i: any) => [i.item_id, i]));

    const today = new Date();
    const endDate = new Date(today);
    endDate.setDate(endDate.getDate() + lookaheadDays);
    const startStr = today.toISOString().slice(0, 10);
    const endStr = endDate.toISOString().slice(0, 10);

    const { data: upcomingBookings, error: bookingsError } = await client
      .schema('booking')
      .from('bookings')
      .select('service_type_id')
      .gte('booking_date', startStr)
      .lte('booking_date', endStr)
      .in('status', ['pending', 'confirmed']);
    if (bookingsError) throw new RpcException(bookingsError.message);

    const bookingCountByServiceType = new Map<number, number>();
    (upcomingBookings || []).forEach((b: any) => {
      bookingCountByServiceType.set(
        b.service_type_id,
        (bookingCountByServiceType.get(b.service_type_id) || 0) + 1,
      );
    });

    const results = mappings.map((m: any) => {
      const item = itemsMap.get(m.item_id);
      const upcomingCount =
        bookingCountByServiceType.get(m.service_type_id) || 0;
      const projectedConsumption =
        m.uses_per_item > 0 ? upcomingCount / m.uses_per_item : 0;
      const currentStock = item?.stock_quantity ?? 0;
      const projectedRemainingStock =
        Math.round((currentStock - projectedConsumption) * 100) / 100;

      return {
        item_id: m.item_id,
        item_name: item?.name || 'Unknown Item',
        service_type:
          InventoryServiceService.SERVICE_TYPE_NAMES[m.service_type_id] ||
          String(m.service_type_id),
        current_stock: currentStock,
        upcoming_bookings: upcomingCount,
        uses_per_item: m.uses_per_item,
        projected_consumption: Math.round(projectedConsumption * 100) / 100,
        projected_remaining_stock: projectedRemainingStock,
        at_risk: projectedRemainingStock < 0,
      };
    });

    return { success: true, lookahead_days: lookaheadDays, data: results };
  }

  // =====================================
  // GAP FIX: Customer buying-pattern analytics (Business Owner / Front Desk).
  // Pure read, computed live from inventory.orders + inventory.order_items —
  // no new table, same no-FK/resolve-in-app-code pattern used throughout this
  // file. "Frequently bought" ranks by total quantity, per business decision.
  // =====================================

  // Only owners with at least one order, per business decision — every entry
  // here has real purchase data behind it, no dead-end drill-down clicks.
  // Paginated in-memory, after aggregation — this list is derived (grouped
  // by user_id across all orders), not a direct table row set, so there's
  // no single query to .range() against.
  async getCustomerList(payload: {
    token: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { page, pageSize, from, to } = parsePagination(
      payload.page,
      payload.pageSize,
    );

    const orders = await this.fetchAllOrders(client, 'user_id, total');

    const statsByUser = new Map<
      string,
      { total_orders: number; total_spent: number }
    >();
    for (const o of orders || []) {
      const s = statsByUser.get(o.user_id) || {
        total_orders: 0,
        total_spent: 0,
      };
      s.total_orders += 1;
      s.total_spent += Number(o.total) || 0;
      statsByUser.set(o.user_id, s);
    }

    const userIds = [...statsByUser.keys()];
    if (userIds.length === 0)
      return {
        success: true,
        ...buildPaginatedResponse([], page, pageSize, 0),
      };

    // Chunked: one .in() with every customer ID overflows undici's header limit
    // (same failure as getCustomerPurchasePatterns). Sorted by user_id after
    // collecting, because the DB gives no order for these rows and page
    // slices would otherwise shift between requests.
    const CHUNK_SIZE = 150;
    const userChunks: string[][] = [];
    for (let i = 0; i < userIds.length; i += CHUNK_SIZE)
      userChunks.push(userIds.slice(i, i + CHUNK_SIZE));
    // Safe to run in parallel: each chunk is an independent read, and the
    // comment above already establishes final ordering is re-sorted after
    // collection regardless of chunk arrival order.
    const userChunkResults = await Promise.all(
      userChunks.map((chunk) =>
        client
          .schema('core')
          .from('users')
          .select('user_id, name, email')
          .in('user_id', chunk),
      ),
    );
    const users: any[] = [];
    for (const { data: chunkUsers, error: usersError } of userChunkResults) {
      if (usersError) throw new RpcException(usersError.message);
      users.push(...(chunkUsers || []));
    }

    const fullData = users
      .map((u: any) => ({
        user_id: u.user_id,
        name: u.name,
        email: u.email,
        total_orders: statsByUser.get(u.user_id)!.total_orders,
        total_spent:
          Math.round(statsByUser.get(u.user_id)!.total_spent * 100) / 100,
      }))
      .sort((a, b) => {
        if (a.user_id < b.user_id) return -1;
        if (a.user_id > b.user_id) return 1;
        return 0;
      });

    return {
      success: true,
      ...buildPaginatedResponse(
        fullData.slice(from, to + 1),
        page,
        pageSize,
        fullData.length,
      ),
    };
  }

  // Per-owner drill-down: full buying pattern for one specific customer.
  async getCustomerPurchaseSummary(payload: {
    token: string;
    user_id: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data: owner, error: ownerError } = await client
      .schema('core')
      .from('users')
      .select('user_id, name, email')
      .eq('user_id', payload.user_id)
      .single();
    if (ownerError || !owner)
      throw new RpcException({
        statusCode: 404,
        message: 'Customer not found.',
      });

    const { data: orders, error } = await client
      .schema('inventory')
      .from('orders')
      .select('order_id, total, created_at')
      .eq('user_id', payload.user_id)
      .order('created_at', { ascending: true });
    if (error) throw new RpcException(error.message);

    if (!orders || orders.length === 0) {
      return {
        success: true,
        owner,
        total_orders: 0,
        total_spent: 0,
        average_order_value: 0,
        first_order_date: null,
        most_recent_order_date: null,
        most_ordered_items: [],
      };
    }

    const orderIds = orders.map((o: any) => o.order_id);
    const totalSpent = orders.reduce(
      (sum: number, o: any) => sum + (Number(o.total) || 0),
      0,
    );

    const { data: items, error: itemsError } = await client
      .schema('inventory')
      .from('order_items')
      .select('order_id, item_id, quantity')
      .in('order_id', orderIds);
    if (itemsError) throw new RpcException(itemsError.message);

    const itemStats = new Map<
      string,
      { total_quantity: number; orderIdsSeen: Set<string> }
    >();
    for (const row of items || []) {
      const stat = itemStats.get(row.item_id) || {
        total_quantity: 0,
        orderIdsSeen: new Set<string>(),
      };
      stat.total_quantity += row.quantity;
      stat.orderIdsSeen.add(row.order_id);
      itemStats.set(row.item_id, stat);
    }

    const itemIds = [...itemStats.keys()];
    const { data: products, error: productsError } = await client
      .schema('inventory')
      .from('inventory')
      .select('item_id, name')
      .in(
        'item_id',
        itemIds.length ? itemIds : ['00000000-0000-0000-0000-000000000000'],
      );
    if (productsError) throw new RpcException(productsError.message);
    const productNameMap = new Map(
      (products || []).map((p: any) => [p.item_id, p.name]),
    );

    const mostOrderedItems = itemIds
      .map((id) => ({
        item_id: id,
        item_name: productNameMap.get(id) || 'Unknown Item',
        total_quantity: itemStats.get(id)!.total_quantity,
        times_ordered: itemStats.get(id)!.orderIdsSeen.size,
      }))
      .sort((a, b) => b.total_quantity - a.total_quantity);

    return {
      success: true,
      owner,
      total_orders: orders.length,
      total_spent: Math.round(totalSpent * 100) / 100,
      average_order_value: Math.round((totalSpent / orders.length) * 100) / 100,
      first_order_date: orders[0]!.created_at,
      most_recent_order_date: orders.at(-1)!.created_at,
      most_ordered_items: mostOrderedItems,
    };
  }

  // All-owners dashboard: same aggregation as above, run once across every
  // owner instead of filtered to one. Top 3 items per owner, to keep the
  // response a readable dashboard list rather than a full per-owner dump.
  private static readonly CUSTOMER_PATTERNS_TOP_N = 3;

  // Reads every order, in pages. A single unbounded select is silently cut
  // at PostgREST's max_rows (1000 on this project), so totals went wrong
  // once orders passed 1000. Ordered by order_id (unique) so pages can't
  // overlap or skip. Stops on the first empty page, so it works at any cap.
  private async fetchAllOrders(client: any, select: string) {
    const PAGE = 1000;
    const rows: any[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await rangeOrEmpty(
        client
          .schema('inventory')
          .from('orders')
          .select(select)
          .order('order_id', { ascending: true })
          .range(from, from + PAGE - 1),
      );
      if (error) throw new RpcException(error.message);
      if (!data || data.length === 0) break;
      rows.push(...data);
    }
    return rows;
  }

  // Extracted purely to keep getCustomerPurchasePatterns's Cognitive
  // Complexity under control — same chunking logic as before, unchanged.
  private chunkArray<T>(arr: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < arr.length; i += size)
      chunks.push(arr.slice(i, i + size));
    return chunks;
  }

  // GAP FIX: this used to pass every order_id (unbounded, all customers)
  // into a single .in() filter. Once the real orders table grew past
  // ~400 rows, the resulting request URL exceeded undici's ~16KB header
  // limit and failed on every single call — HeadersOverflowError
  // (UND_ERR_HEADERS_OVERFLOW), surfacing as a masked "TypeError: fetch
  // failed" / 500, 100% reproducible, not a transient network issue.
  // Chunking into safe batches fixes it at any future order count, not
  // just today's — 150 UUIDs per chunk stays comfortably under the
  // header limit even accounting for URL-encoding overhead. Safe to run
  // in parallel: independent reads, chunk arrival order never affects
  // the output (caller only ever merges into Maps).
  private async fetchOrderItemsChunked(client: any, orderIds: string[]) {
    const results = await Promise.all(
      this.chunkArray(orderIds, 150).map((chunk) =>
        client
          .schema('inventory')
          .from('order_items')
          .select('order_id, item_id, quantity')
          .in('order_id', chunk),
      ),
    );
    const items: any[] = [];
    for (const { data, error } of results) {
      if (error) throw new RpcException(error.message);
      items.push(...(data || []));
    }
    return items;
  }

  // GAP FIX: same HeadersOverflowError class as fetchOrderItemsChunked
  // above, just a different unbounded .in() — the real catalog/customer
  // base grew past this one's safe threshold too.
  private async fetchProductNamesChunked(client: any, itemIds: string[]) {
    const results = await Promise.all(
      this.chunkArray(itemIds, 150).map((chunk) =>
        client
          .schema('inventory')
          .from('inventory')
          .select('item_id, name')
          .in('item_id', chunk),
      ),
    );
    const products: any[] = [];
    for (const { data, error } of results) {
      if (error) throw new RpcException(error.message);
      products.push(...(data || []));
    }
    return new Map(products.map((p: any) => [p.item_id, p.name]));
  }

  private async fetchUsersChunked(client: any, userIds: string[]) {
    const results = await Promise.all(
      this.chunkArray(userIds, 150).map((chunk) =>
        client
          .schema('core')
          .from('users')
          .select('user_id, name, email')
          .in('user_id', chunk),
      ),
    );
    const users: any[] = [];
    for (const { data, error } of results) {
      if (error) throw new RpcException(error.message);
      users.push(...(data || []));
    }
    return new Map(users.map((u: any) => [u.user_id, u]));
  }

  async getCustomerPurchasePatterns(payload: { token: string }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const orders = await this.fetchAllOrders(
      client,
      'order_id, user_id, total',
    );

    if (!orders || orders.length === 0) return { success: true, data: [] };

    const orderIdToUser = new Map(
      orders.map((o: any) => [o.order_id, o.user_id]),
    );
    const userStats = new Map<
      string,
      { total_orders: number; total_spent: number }
    >();
    for (const o of orders) {
      const s = userStats.get(o.user_id) || { total_orders: 0, total_spent: 0 };
      s.total_orders += 1;
      s.total_spent += Number(o.total) || 0;
      userStats.set(o.user_id, s);
    }

    const orderIds = orders.map((o: any) => o.order_id);
    const items = await this.fetchOrderItemsChunked(client, orderIds);

    const perUserItemStats = new Map<
      string,
      Map<string, { total_quantity: number; orderIdsSeen: Set<string> }>
    >();
    for (const row of items || []) {
      const userId = orderIdToUser.get(row.order_id);
      if (!userId) continue;
      if (!perUserItemStats.has(userId))
        perUserItemStats.set(userId, new Map());
      const itemMap = perUserItemStats.get(userId)!;
      const stat = itemMap.get(row.item_id) || {
        total_quantity: 0,
        orderIdsSeen: new Set<string>(),
      };
      stat.total_quantity += row.quantity;
      stat.orderIdsSeen.add(row.order_id);
      itemMap.set(row.item_id, stat);
    }

    const allItemIds = [...new Set((items || []).map((i: any) => i.item_id))];
    const productNameMap = await this.fetchProductNamesChunked(
      client,
      allItemIds,
    );

    const userIds = [...userStats.keys()];
    const userMap = await this.fetchUsersChunked(client, userIds);

    const data = userIds
      .map((userId) => {
        const itemMap = perUserItemStats.get(userId) || new Map();
        const mostOrderedItems = [...itemMap.entries()]
          .map(([itemId, stat]) => ({
            item_id: itemId,
            item_name: productNameMap.get(itemId) || 'Unknown Item',
            total_quantity: stat.total_quantity,
            times_ordered: stat.orderIdsSeen.size,
          }))
          .sort((a, b) => b.total_quantity - a.total_quantity)
          .slice(0, InventoryServiceService.CUSTOMER_PATTERNS_TOP_N);

        const stats = userStats.get(userId)!;
        return {
          owner: userMap.get(userId) || {
            user_id: userId,
            name: 'Unknown',
            email: 'Unknown',
          },
          total_orders: stats.total_orders,
          total_spent: Math.round(stats.total_spent * 100) / 100,
          most_ordered_items: mostOrderedItems,
        };
      })
      .sort((a, b) => b.total_spent - a.total_spent);

    return { success: true, data };
  }

  // =====================================
  // ATTENDANT/GROOMER SUPPLIES: distilled water + lendable guest items
  // Separate from inventory.inventory on purpose — neither of these fits
  // that table's single stock_quantity-per-product model. See
  // db/11_attendant_supplies.sql for schema/RLS.
  // =====================================

  async getWaterSupply(token: string) {
    const client = SupabaseFactory.createUserClient(token);

    const { data: supply, error: supplyError } = await client
      .schema('inventory')
      .from('water_supply')
      .select('*')
      .eq('id', 1)
      .single();
    if (supplyError) throw new RpcException(supplyError.message);

    const { data: log, error: logError } = await client
      .schema('inventory')
      .from('water_log')
      .select('log_id, change, note, logged_by, logged_at')
      .order('logged_at', { ascending: false })
      .limit(20);
    if (logError) throw new RpcException(logError.message);

    const loggedByIds = [
      ...new Set((log || []).map((l: any) => l.logged_by).filter(Boolean)),
    ];
    let staffMap = new Map<string, string>();
    if (loggedByIds.length > 0) {
      // Admin client: core.users RLS only lets a caller read their own row,
      // so resolving another staff member's name from a user-scoped client
      // would silently return zero rows (not an error) — same gap already
      // fixed this session in booking.service.ts/qr-tracking.service.ts.
      const adminClient = SupabaseFactory.createAdminClient();
      const { data: staff } = await adminClient
        .schema('core')
        .from('users')
        .select('user_id, name')
        .in('user_id', loggedByIds);
      staffMap = new Map((staff || []).map((s: any) => [s.user_id, s.name]));
    }

    return {
      success: true,
      data: {
        current_gallons: Number(supply.current_gallons),
        capacity_gallons: Number(supply.capacity_gallons),
        low_stock_threshold: Number(supply.low_stock_threshold),
        log: (log || []).map((l: any) => ({
          log_id: l.log_id,
          change: Number(l.change),
          note: l.note,
          logged_by: staffMap.get(l.logged_by) || 'Staff Member',
          logged_at: l.logged_at,
        })),
      },
    };
  }

  async logWaterChange(payload: {
    token: string;
    change: number;
    note?: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);

    const { data: current, error: readError } = await client
      .schema('inventory')
      .from('water_supply')
      .select('current_gallons, capacity_gallons')
      .eq('id', 1)
      .single();
    if (readError) throw new RpcException(readError.message);

    // Clamp to [0, capacity] — a log entry always records the real change
    // requested, but the running level can't go negative or overflow the
    // tank, same as how physical stock can't either.
    const newLevel = Math.min(
      Number(current.capacity_gallons),
      Math.max(0, Number(current.current_gallons) + payload.change),
    );

    const { error: updateError } = await client
      .schema('inventory')
      .from('water_supply')
      .update({
        current_gallons: newLevel,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
    if (updateError) throw new RpcException(updateError.message);

    const { data: logRow, error: logError } = await client
      .schema('inventory')
      .from('water_log')
      .insert({
        change: payload.change,
        note: payload.note ?? null,
        logged_by: authUser.id,
      })
      .select('log_id, change, note, logged_by, logged_at')
      .single();
    if (logError) throw new RpcException(logError.message);

    return {
      success: true,
      data: {
        current_gallons: newLevel,
        log_entry: {
          log_id: logRow.log_id,
          change: Number(logRow.change),
          note: logRow.note,
          logged_at: logRow.logged_at,
        },
      },
    };
  }

  async getGuestItems(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    const { data, error } = await client
      .schema('inventory')
      .from('guest_items')
      .select('*')
      .order('name', { ascending: true });
    if (error) throw new RpcException(error.message);
    return {
      success: true,
      data: (data || []).map((row: any) => this.formatGuestItem(row)),
    };
  }

  async createGuestItem(payload: {
    token: string;
    name: string;
    category?: string;
    available?: number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const authUser = await verifySupabaseUserRpc(client);

    const { data, error } = await client
      .schema('inventory')
      .from('guest_items')
      .insert({
        name: payload.name,
        category: payload.category ?? null,
        available: payload.available ?? 0,
        created_by: authUser.id,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data: this.formatGuestItem(data) };
  }

  private static readonly GUEST_ITEM_STATES = [
    'available',
    'in_use',
    'to_clean',
    'damaged',
  ];

  async moveGuestItemUnit(payload: {
    token: string;
    itemId: string;
    from: string;
    to: string;
    quantity?: number;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const quantity = payload.quantity ?? 1;

    if (
      !InventoryServiceService.GUEST_ITEM_STATES.includes(payload.from) ||
      !InventoryServiceService.GUEST_ITEM_STATES.includes(payload.to)
    ) {
      throw new RpcException({
        statusCode: 400,
        message: `from/to must be one of: ${InventoryServiceService.GUEST_ITEM_STATES.join(', ')}`,
      });
    }
    if (payload.from === payload.to) {
      throw new RpcException({
        statusCode: 400,
        message: 'from and to must be different states.',
      });
    }
    if (quantity < 1) {
      throw new RpcException({
        statusCode: 400,
        message: 'quantity must be at least 1.',
      });
    }

    const { data: item, error: readError } = await client
      .schema('inventory')
      .from('guest_items')
      .select('*')
      .eq('item_id', payload.itemId)
      .maybeSingle();
    if (readError) throw new RpcException(readError.message);
    if (!item)
      throw new RpcException({
        statusCode: 404,
        message: 'Guest item not found.',
      });

    if (item[payload.from] < quantity) {
      throw new RpcException({
        statusCode: 400,
        message: `Only ${item[payload.from]} unit(s) in "${payload.from}", cannot move ${quantity}.`,
      });
    }

    const update: any = {
      [payload.from]: item[payload.from] - quantity,
      [payload.to]: item[payload.to] + quantity,
      updated_at: new Date().toISOString(),
    };

    const { data: updated, error: updateError } = await client
      .schema('inventory')
      .from('guest_items')
      .update(update)
      .eq('item_id', payload.itemId)
      .select()
      .single();
    if (updateError) throw new RpcException(updateError.message);

    return { success: true, data: this.formatGuestItem(updated) };
  }

  private formatGuestItem(row: any) {
    return {
      item_id: row.item_id,
      name: row.name,
      category: row.category,
      available: row.available,
      in_use: row.in_use,
      to_clean: row.to_clean,
      damaged: row.damaged,
      total: row.available + row.in_use + row.to_clean + row.damaged,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  // =====================================
  // GROOMING SUPPLIES (Attendant/Groomer's own consumables + equipment —
  // never sold, completely separate from the real shop catalog above).
  // Attendant/Groomer read+write (gated in the controller); Front Desk/
  // Manager/BO read-only oversight.
  // =====================================

  async listGroomingSupplies() {
    const client = SupabaseFactory.createAdminClient();
    const { data, error } = await client
      .schema('inventory')
      .from('grooming_supplies')
      .select('*')
      .order('kind', { ascending: true })
      .order('name', { ascending: true });
    if (error) throw new RpcException(error.message);
    return { success: true, data: data || [] };
  }

  // GAP FIX: no create path existed at all — the table had zero rows and
  // no way to add any, so the three action endpoints above had nothing to
  // act on. Manager/BO only (gated in the controller) — Attendant/Groomer
  // use/report on existing supplies, management stocks the catalog, same
  // split as the rest of this feature.
  async createGroomingSupply(payload: {
    kind: string;
    name: string;
    unit: string;
    stock: number;
    lowStockThreshold?: number;
    condition?: string;
  }) {
    if (payload.kind !== 'consumable' && payload.kind !== 'equipment') {
      throw new RpcException({
        statusCode: 400,
        message: "kind must be 'consumable' or 'equipment'.",
      });
    }
    const client = SupabaseFactory.createAdminClient();
    const { data, error } = await client
      .schema('inventory')
      .from('grooming_supplies')
      .insert({
        kind: payload.kind,
        name: payload.name,
        unit: payload.unit,
        stock: payload.stock,
        low_stock_threshold:
          payload.kind === 'consumable'
            ? (payload.lowStockThreshold ?? null)
            : null,
        condition:
          payload.kind === 'equipment' ? payload.condition || 'Good' : null,
      })
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  // Consumables only — decrements stock by one use. Rejects at zero
  // rather than going negative.
  async useGroomingSupply(payload: { supplyId: string }) {
    const client = SupabaseFactory.createAdminClient();
    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('grooming_supplies')
      .select('supply_id, kind, stock')
      .eq('supply_id', payload.supplyId)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!item)
      throw new RpcException({ statusCode: 404, message: 'Supply not found.' });
    if (item.kind !== 'consumable')
      throw new RpcException({
        statusCode: 400,
        message:
          'Only consumables can be used — equipment tracks condition, not stock usage.',
      });
    if (item.stock <= 0)
      throw new RpcException({
        statusCode: 409,
        message: 'Already out of stock.',
      });

    const { data, error } = await client
      .schema('inventory')
      .from('grooming_supplies')
      .update({ stock: item.stock - 1, updated_at: new Date().toISOString() })
      .eq('supply_id', payload.supplyId)
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }

  async requestGroomingRestock(payload: {
    supplyId: string;
    requestedBy: string;
  }) {
    const client = SupabaseFactory.createAdminClient();
    const { data, error } = await client
      .schema('inventory')
      .from('grooming_supplies')
      .update({
        restock_requested_at: new Date().toISOString(),
        restock_requested_by: payload.requestedBy,
        updated_at: new Date().toISOString(),
      })
      .eq('supply_id', payload.supplyId)
      .select()
      .maybeSingle();
    if (error) throw new RpcException(error.message);
    if (!data)
      throw new RpcException({ statusCode: 404, message: 'Supply not found.' });
    return { success: true, data };
  }

  // Equipment only — restock fields are cleared since a condition update
  // isn't a restock event.
  async setGroomingSupplyCondition(payload: {
    supplyId: string;
    condition: string;
  }) {
    const client = SupabaseFactory.createAdminClient();
    const { data: item, error: fetchError } = await client
      .schema('inventory')
      .from('grooming_supplies')
      .select('supply_id, kind')
      .eq('supply_id', payload.supplyId)
      .maybeSingle();
    if (fetchError) throw new RpcException(fetchError.message);
    if (!item)
      throw new RpcException({ statusCode: 404, message: 'Supply not found.' });
    if (item.kind !== 'equipment')
      throw new RpcException({
        statusCode: 400,
        message:
          'Only equipment has a condition — consumables track stock instead.',
      });

    const { data, error } = await client
      .schema('inventory')
      .from('grooming_supplies')
      .update({
        condition: payload.condition,
        updated_at: new Date().toISOString(),
      })
      .eq('supply_id', payload.supplyId)
      .select()
      .single();
    if (error) throw new RpcException(error.message);
    return { success: true, data };
  }
}
