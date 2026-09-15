import { Controller, Post, Get, Patch, Delete, Body, Param, Query, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { RolesGuard, Roles } from '@app/common';

// No class-level @UseGuards here on purpose: GET /shop/products is a public
// storefront browse route (guests aren't logged in yet), while every other
// route below is individually guarded with @UseGuards(RolesGuard) @Roles(4).
@Controller('shop')
export class ShopGatewayController {
  constructor(@Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy) {}

  // =====================================
  // PUBLIC STOREFRONT BROWSE (no auth required)
  // =====================================
  @Get('products')
  async getShopProducts(
    @Query('category') category?: string,
    @Query('search') search?: string,
    @Query('min_price') minPrice?: string,
    @Query('max_price') maxPrice?: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_shop_products' },
      { category, search, minPrice, maxPrice },
    );
  }

  // =====================================
  // WISHLIST (Pet Owner only)
  // =====================================
  @Get('wishlist')
  @UseGuards(RolesGuard)
  @Roles(4)
  async getWishlist(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_wishlist' },
      { token: req.user.access_token, ownerId: req.user.user_id },
    );
  }

  @Post('wishlist')
  @UseGuards(RolesGuard)
  @Roles(4)
  async addToWishlist(@Request() req: any, @Body('item_id') itemId: string) {
    return this.inventoryClient.send(
      { cmd: 'add_to_wishlist' },
      { token: req.user.access_token, ownerId: req.user.user_id, itemId },
    );
  }

  @Delete('wishlist/:item_id')
  @UseGuards(RolesGuard)
  @Roles(4)
  async removeFromWishlist(@Request() req: any, @Param('item_id') itemId: string) {
    return this.inventoryClient.send(
      { cmd: 'remove_from_wishlist' },
      { token: req.user.access_token, ownerId: req.user.user_id, itemId },
    );
  }

  // =====================================
  // CART (Pet Owner only)
  // =====================================
  @Get('cart')
  @UseGuards(RolesGuard)
  @Roles(4)
  async getCart(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_cart' },
      { token: req.user.access_token, ownerId: req.user.user_id },
    );
  }

  @Post('cart')
  @UseGuards(RolesGuard)
  @Roles(4)
  async addToCart(@Request() req: any, @Body('item_id') itemId: string, @Body('quantity') quantity: number) {
    return this.inventoryClient.send(
      { cmd: 'add_to_cart' },
      { token: req.user.access_token, ownerId: req.user.user_id, itemId, quantity },
    );
  }

  @Patch('cart/:item_id')
  @UseGuards(RolesGuard)
  @Roles(4)
  async updateCartItem(@Request() req: any, @Param('item_id') itemId: string, @Body('quantity') quantity: number) {
    return this.inventoryClient.send(
      { cmd: 'update_cart_item' },
      { token: req.user.access_token, ownerId: req.user.user_id, itemId, quantity },
    );
  }

  @Delete('cart/:item_id')
  @UseGuards(RolesGuard)
  @Roles(4)
  async removeFromCart(@Request() req: any, @Param('item_id') itemId: string) {
    return this.inventoryClient.send(
      { cmd: 'remove_from_cart' },
      { token: req.user.access_token, ownerId: req.user.user_id, itemId },
    );
  }

  // =====================================
  // CHECKOUT & ORDERS (Pet Owner only)
  // =====================================
  @Post('checkout')
  @UseGuards(RolesGuard)
  @Roles(4)
  async checkout(@Request() req: any, @Body('delivery_method') deliveryMethod: string) {
    return this.inventoryClient.send(
      { cmd: 'checkout' },
      { token: req.user.access_token, ownerId: req.user.user_id, deliveryMethod },
    );
  }

  @Get('orders')
  @UseGuards(RolesGuard)
  @Roles(4)
  async getMyOrders(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_my_orders' },
      { token: req.user.access_token, ownerId: req.user.user_id },
    );
  }

  // GAP FIX: staff fulfillment — orders had a status column but no way to
  // ever change it after checkout creates them as 'pending'.
  @Patch('orders/:order_id/status')
  @UseGuards(RolesGuard)
  @Roles(1, 2)
  async updateOrderStatus(@Request() req: any, @Param('order_id') orderId: string, @Body('status') status: string) {
    return this.inventoryClient.send(
      { cmd: 'update_order_status' },
      { token: req.user.access_token, orderId, status },
    );
  }
}
