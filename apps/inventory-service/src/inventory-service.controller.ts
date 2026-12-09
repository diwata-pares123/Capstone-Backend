import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { InventoryServiceService } from './inventory-service.service';

@Controller()
export class InventoryServiceController {
  constructor(private readonly inventoryService: InventoryServiceService) {}

  @MessagePattern({ cmd: 'get_catalog' })
  async getCatalog(
    @Payload() data: { token: string; page?: string; pageSize?: string },
  ) {
    return this.inventoryService.getCatalog(
      data.token,
      data.page,
      data.pageSize,
    );
  }

  @MessagePattern({ cmd: 'get_reports_inventory_summary' })
  async getReportsInventorySummary() {
    return this.inventoryService.getReportsInventorySummary();
  }

  @MessagePattern({ cmd: 'register_product' })
  async registerProduct(@Payload() data: any) {
    return this.inventoryService.registerProduct(data);
  }

  @MessagePattern({ cmd: 'restock_item' })
  async restockItem(@Payload() data: any) {
    return this.inventoryService.restockItem(data);
  }

  @MessagePattern({ cmd: 'deactivate_item' })
  async deactivateItem(
    @Payload()
    data: {
      token: string;
      item_id: string;
      confirm_password: string;
    },
  ) {
    return this.inventoryService.deactivateItem(data);
  }

  @MessagePattern({ cmd: 'list_grooming_supplies' })
  async listGroomingSupplies() {
    return this.inventoryService.listGroomingSupplies();
  }

  @MessagePattern({ cmd: 'create_grooming_supply' })
  async createGroomingSupply(
    @Payload()
    data: {
      kind: string;
      name: string;
      unit: string;
      stock: number;
      lowStockThreshold?: number;
      condition?: string;
    },
  ) {
    return this.inventoryService.createGroomingSupply(data);
  }

  @MessagePattern({ cmd: 'use_grooming_supply' })
  async useGroomingSupply(@Payload() data: { supplyId: string }) {
    return this.inventoryService.useGroomingSupply(data);
  }

  @MessagePattern({ cmd: 'request_grooming_restock' })
  async requestGroomingRestock(
    @Payload() data: { supplyId: string; requestedBy: string },
  ) {
    return this.inventoryService.requestGroomingRestock(data);
  }

  @MessagePattern({ cmd: 'set_grooming_supply_condition' })
  async setGroomingSupplyCondition(
    @Payload() data: { supplyId: string; condition: string },
  ) {
    return this.inventoryService.setGroomingSupplyCondition(data);
  }

  @MessagePattern({ cmd: 'reactivate_item' })
  async reactivateItem(
    @Payload()
    data: {
      token: string;
      item_id: string;
      confirm_password: string;
    },
  ) {
    return this.inventoryService.reactivateItem(data);
  }

  @MessagePattern({ cmd: 'get_purchase_request' })
  async getPurchaseRequest(@Payload() data: { token: string; itemId: string }) {
    return this.inventoryService.getPurchaseRequest(data);
  }

  @MessagePattern({ cmd: 'save_purchase_request' })
  async savePurchaseRequest(@Payload() data: any) {
    return this.inventoryService.savePurchaseRequest(data);
  }

  @MessagePattern({ cmd: 'clear_purchase_request' })
  async clearPurchaseRequest(
    @Payload() data: { token: string; itemId: string },
  ) {
    return this.inventoryService.clearPurchaseRequest(data);
  }

  @MessagePattern({ cmd: 'get_delivery_slip' })
  async getDeliverySlip(@Payload() data: { token: string; itemId: string }) {
    return this.inventoryService.getDeliverySlip(data);
  }

  @MessagePattern({ cmd: 'save_delivery_slip' })
  async saveDeliverySlip(@Payload() data: any) {
    return this.inventoryService.saveDeliverySlip(data);
  }

  @MessagePattern({ cmd: 'clear_delivery_slip' })
  async clearDeliverySlip(@Payload() data: { token: string; itemId: string }) {
    return this.inventoryService.clearDeliverySlip(data);
  }

  @MessagePattern({ cmd: 'update_product' })
  async updateProduct(@Payload() data: any) {
    return this.inventoryService.updateProduct(data);
  }

  @MessagePattern({ cmd: 'get_low_stock' })
  async getLowStock(@Payload() data: { token: string }) {
    return this.inventoryService.getLowStock(data.token);
  }

  @MessagePattern({ cmd: 'deduct_inventory' })
  async deductInventory(
    @Payload() data: { barcode: string; quantity_used: number; token: string },
  ) {
    return this.inventoryService.deductInventory(data);
  }

  @MessagePattern({ cmd: 'restore_inventory_stock' })
  async restoreInventoryStock(
    @Payload() data: { item_id: string; quantity: number },
  ) {
    return this.inventoryService.restoreInventoryStock(data);
  }

  // GAP FIX: POS scan essential-vs-add-on check -- is this barcode's item
  // mapped as "essential" (already included in the price) for the
  // booking's service type, and if so, how many free uses does that allow
  // per booking? Pure lookup against inventory's own service_type_supplies;
  // the gateway resolves service_type_id first (booking-service's own
  // schema, not this one) since no microservice-to-microservice calls.
  @MessagePattern({ cmd: 'check_essential_supply' })
  async checkEssentialSupply(
    @Payload() data: { token: string; service_type_id: number; item_id: string },
  ) {
    return this.inventoryService.checkEssentialSupply(data);
  }

  @MessagePattern({ cmd: 'get_deduction_report' })
  async getDeductionReport(
    @Payload() data: { month: string; year: string; token: string },
  ) {
    return this.inventoryService.getDeductionReport(data);
  }

  // =====================================
  // PET SHOP (GAP FIX)
  // =====================================
  @MessagePattern({ cmd: 'get_shop_products' })
  async getShopProducts(
    @Payload()
    data: {
      category?: string;
      search?: string;
      minPrice?: string;
      maxPrice?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.inventoryService.getShopProducts(data);
  }

  @MessagePattern({ cmd: 'get_wishlist' })
  async getWishlist(@Payload() data: { token: string; ownerId: string }) {
    return this.inventoryService.getWishlist(data);
  }

  @MessagePattern({ cmd: 'add_to_wishlist' })
  async addToWishlist(
    @Payload() data: { token: string; ownerId: string; itemId: string },
  ) {
    return this.inventoryService.addToWishlist(data);
  }

  @MessagePattern({ cmd: 'remove_from_wishlist' })
  async removeFromWishlist(
    @Payload() data: { token: string; ownerId: string; itemId: string },
  ) {
    return this.inventoryService.removeFromWishlist(data);
  }

  @MessagePattern({ cmd: 'get_cart' })
  async getCart(@Payload() data: { token: string; ownerId: string }) {
    return this.inventoryService.getCart(data);
  }

  @MessagePattern({ cmd: 'add_to_cart' })
  async addToCart(
    @Payload()
    data: {
      token: string;
      ownerId: string;
      itemId: string;
      quantity: number;
    },
  ) {
    return this.inventoryService.addToCart(data);
  }

  @MessagePattern({ cmd: 'update_cart_item' })
  async updateCartItem(
    @Payload()
    data: {
      token: string;
      ownerId: string;
      cartItemId: string;
      quantity: number;
    },
  ) {
    return this.inventoryService.updateCartItem(data);
  }

  @MessagePattern({ cmd: 'remove_from_cart' })
  async removeFromCart(
    @Payload() data: { token: string; ownerId: string; cartItemId: string },
  ) {
    return this.inventoryService.removeFromCart(data);
  }

  @MessagePattern({ cmd: 'checkout' })
  async checkout(
    @Payload()
    data: {
      token: string;
      ownerId: string;
      deliveryMethod: string;
      cartItemIds?: string[];
    },
  ) {
    return this.inventoryService.checkout(data);
  }

  @MessagePattern({ cmd: 'get_my_orders' })
  async getMyOrders(
    @Payload()
    data: {
      token: string;
      ownerId: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.inventoryService.getMyOrders(data);
  }

  @MessagePattern({ cmd: 'update_order_status' })
  async updateOrderStatus(
    @Payload()
    data: {
      token: string;
      orderId: string;
      status: string;
      deliveryNotes?: string;
    },
  ) {
    return this.inventoryService.updateOrderStatus(data);
  }

  @MessagePattern({ cmd: 'get_all_orders' })
  async getAllOrders(
    @Payload() data: { token: string; page?: string; pageSize?: string },
  ) {
    return this.inventoryService.getAllOrders(data);
  }

  @MessagePattern({ cmd: 'set_order_payment_status' })
  async setOrderPaymentStatus(
    @Payload() data: { orderId: string; paymentStatus: string },
  ) {
    return this.inventoryService.setOrderPaymentStatus(data);
  }

  @MessagePattern({ cmd: 'cancel_my_order' })
  async cancelMyOrder(
    @Payload() data: { token: string; ownerId: string; orderId: string },
  ) {
    return this.inventoryService.cancelMyOrder(data);
  }

  // =====================================
  // GAP FIX: Service-type-supply mapping + predictive shortage projection
  // =====================================
  @MessagePattern({ cmd: 'get_service_supplies' })
  async getServiceSupplies(@Payload() data: { token: string }) {
    return this.inventoryService.getServiceSupplies(data);
  }

  @MessagePattern({ cmd: 'create_service_supply' })
  async createServiceSupply(
    @Payload()
    data: {
      token: string;
      service_type: string;
      item_id: string;
      uses_per_item: number;
    },
  ) {
    return this.inventoryService.createServiceSupply(data);
  }

  @MessagePattern({ cmd: 'update_service_supply' })
  async updateServiceSupply(
    @Payload()
    data: {
      token: string;
      mapping_id: string;
      uses_per_item: number;
    },
  ) {
    return this.inventoryService.updateServiceSupply(data);
  }

  @MessagePattern({ cmd: 'delete_service_supply' })
  async deleteServiceSupply(
    @Payload() data: { token: string; mapping_id: string },
  ) {
    return this.inventoryService.deleteServiceSupply(data);
  }

  @MessagePattern({ cmd: 'get_projected_shortages' })
  async getProjectedShortages(
    @Payload() data: { token: string; lookaheadDays?: number },
  ) {
    return this.inventoryService.getProjectedShortages(data);
  }

  @MessagePattern({ cmd: 'get_customer_list' })
  async getCustomerList(
    @Payload() data: { token: string; page?: string; pageSize?: string },
  ) {
    return this.inventoryService.getCustomerList(data);
  }

  @MessagePattern({ cmd: 'get_customer_purchase_summary' })
  async getCustomerPurchaseSummary(
    @Payload() data: { token: string; user_id: string },
  ) {
    return this.inventoryService.getCustomerPurchaseSummary(data);
  }

  @MessagePattern({ cmd: 'get_customer_purchase_patterns' })
  async getCustomerPurchasePatterns(@Payload() data: { token: string }) {
    return this.inventoryService.getCustomerPurchasePatterns(data);
  }

  @MessagePattern({ cmd: 'get_water_supply' })
  async getWaterSupply(@Payload() data: { token: string }) {
    return this.inventoryService.getWaterSupply(data.token);
  }

  @MessagePattern({ cmd: 'log_water_change' })
  async logWaterChange(
    @Payload() data: { token: string; change: number; note?: string },
  ) {
    return this.inventoryService.logWaterChange(data);
  }

  @MessagePattern({ cmd: 'get_guest_items' })
  async getGuestItems(@Payload() data: { token: string }) {
    return this.inventoryService.getGuestItems(data.token);
  }

  @MessagePattern({ cmd: 'create_guest_item' })
  async createGuestItem(
    @Payload()
    data: {
      token: string;
      name: string;
      category?: string;
      available?: number;
    },
  ) {
    return this.inventoryService.createGuestItem(data);
  }

  @MessagePattern({ cmd: 'move_guest_item_unit' })
  async moveGuestItemUnit(
    @Payload()
    data: {
      token: string;
      itemId: string;
      from: string;
      to: string;
      quantity?: number;
    },
  ) {
    return this.inventoryService.moveGuestItemUnit(data);
  }
}
