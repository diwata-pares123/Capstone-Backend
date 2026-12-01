import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  Request,
  Inject,
} from '@nestjs/common';
import { CacheInterceptor } from '@nestjs/cache-manager';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import {
  RolesGuard,
  Roles,
  ConfirmationGuard,
  RequiresConfirmation,
} from '@app/common';
import { WishlistItemDto } from './dto/shop/wishlist-item.dto';
import { AddToCartDto } from './dto/shop/add-to-cart.dto';
import { UpdateCartItemDto } from './dto/shop/update-cart-item.dto';
import { CheckoutDto } from './dto/shop/checkout.dto';
import { UpdateOrderStatusDto } from './dto/shop/update-order-status.dto';
import { ConfirmActionDto } from './dto/shared/confirm-action.dto';
import {
  GetShopProductsResponseDto,
  GetWishlistResponseDto,
  AddToWishlistResponseDto,
  SimpleMessageResponseDto,
  GetCartResponseDto,
  CheckoutResponseDto,
  GetMyOrdersResponseDto,
  UpdateOrderStatusResponseDto,
  CancelMyOrderResponseDto,
  GetCustomerListResponseDto,
  GetCustomerPurchasePatternsResponseDto,
  GetCustomerPurchaseSummaryResponseDto,
} from './dto/shop/shop-responses.dto';

// No class-level @UseGuards here on purpose: GET /shop/products is a public
// storefront browse route (guests aren't logged in yet), while every other
// route below is individually guarded with @UseGuards(RolesGuard) @Roles(4).
@ApiTags('Shop')
@Controller('shop')
export class ShopGatewayController {
  constructor(
    @Inject('INVENTORY_SERVICE') private readonly inventoryClient: ClientProxy,
  ) {}

  // =====================================
  // PUBLIC STOREFRONT BROWSE (no auth required)
  // =====================================
  // GAP FIX: in-memory, TTL-only caching (60s, see api.module.ts) — the only
  // cached endpoint in the codebase, per business decision. CacheInterceptor
  // auto-caches GET requests keyed by the full request URL including query
  // string, so each distinct filter/page combination gets its own cache
  // entry — never mixed with another. No explicit invalidation anywhere:
  // checkout already re-validates real stock live, so a stale cached page
  // can only ever show a browsing customer a number up to 60s old, never
  // cause an actual oversell.
  @UseInterceptors(CacheInterceptor)
  @Get('products')
  @ApiOperation({
    summary:
      'Browse the public shop product catalog (no auth required, paginated, page 1/20 by default, cached 60s)',
  })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'min_price', required: false })
  @ApiQuery({ name: 'max_price', required: false })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetShopProductsResponseDto })
  getShopProducts(
    @Query('category') category?: string,
    @Query('search') search?: string,
    @Query('min_price') minPrice?: string,
    @Query('max_price') maxPrice?: string,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_shop_products' },
      { category, search, minPrice, maxPrice, page, pageSize },
    );
  }

  // =====================================
  // WISHLIST (Pet Owner only)
  // =====================================
  @Get('wishlist')
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Fetch the logged-in Pet Owner's wishlist" })
  @ApiResponse({ status: 200, type: GetWishlistResponseDto })
  getWishlist(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_wishlist' },
      { token: req.user.access_token, ownerId: req.user.user_id },
    );
  }

  @Post('wishlist')
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add an item to the wishlist' })
  @ApiResponse({ status: 201, type: AddToWishlistResponseDto })
  addToWishlist(@Request() req: any, @Body() body: WishlistItemDto) {
    return this.inventoryClient.send(
      { cmd: 'add_to_wishlist' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        itemId: body.item_id,
      },
    );
  }

  @Delete('wishlist/:item_id')
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove an item from the wishlist' })
  @ApiResponse({ status: 200, type: SimpleMessageResponseDto })
  removeFromWishlist(@Request() req: any, @Param('item_id') itemId: string) {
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
  @ApiBearerAuth()
  @ApiOperation({ summary: "Fetch the logged-in Pet Owner's cart" })
  @ApiResponse({ status: 200, type: GetCartResponseDto })
  getCart(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_cart' },
      { token: req.user.access_token, ownerId: req.user.user_id },
    );
  }

  @Post('cart')
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add an item to the cart' })
  @ApiResponse({ status: 201, type: SimpleMessageResponseDto })
  addToCart(@Request() req: any, @Body() body: AddToCartDto) {
    return this.inventoryClient.send(
      { cmd: 'add_to_cart' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        itemId: body.item_id,
        quantity: body.quantity,
      },
    );
  }

  @Patch('cart/:item_id')
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update the quantity of a cart item' })
  @ApiResponse({ status: 200, type: SimpleMessageResponseDto })
  updateCartItem(
    @Request() req: any,
    @Param('item_id') cartItemId: string,
    @Body() body: UpdateCartItemDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'update_cart_item' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        cartItemId,
        quantity: body.quantity,
      },
    );
  }

  @Delete('cart/:item_id')
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove an item from the cart' })
  @ApiResponse({ status: 200, type: SimpleMessageResponseDto })
  removeFromCart(@Request() req: any, @Param('item_id') cartItemId: string) {
    return this.inventoryClient.send(
      { cmd: 'remove_from_cart' },
      { token: req.user.access_token, ownerId: req.user.user_id, cartItemId },
    );
  }

  // =====================================
  // CHECKOUT & ORDERS (Pet Owner only)
  // =====================================
  @Post('checkout')
  @UseGuards(RolesGuard, ConfirmationGuard)
  @Roles(4)
  @RequiresConfirmation()
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Check out the Pet Owner\'s cart into an order. Requires "confirmed": true in the body.',
  })
  @ApiResponse({ status: 201, type: CheckoutResponseDto })
  checkout(@Request() req: any, @Body() body: CheckoutDto) {
    return this.inventoryClient.send(
      { cmd: 'checkout' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        deliveryMethod: body.delivery_method,
        cartItemIds: body.cart_item_ids,
      },
    );
  }

  @Get('orders')
  @UseGuards(RolesGuard)
  @Roles(4)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Fetch the logged-in Pet Owner's order history (paginated, page 1/20 by default)",
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetMyOrdersResponseDto })
  getMyOrders(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_my_orders' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        page,
        pageSize,
      },
    );
  }

  // GAP FIX: staff fulfillment — orders had a status column but no way to
  // ever change it after checkout creates them as 'pending'.
  @Patch('orders/:order_id/status')
  @UseGuards(RolesGuard)
  @Roles(1, 2)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Update an order's fulfillment status (staff only). Optionally attach/update a delivery_notes reference (e.g. courier name, tracking number) in the same call -- independent of status.",
  })
  @ApiResponse({ status: 200, type: UpdateOrderStatusResponseDto })
  updateOrderStatus(
    @Request() req: any,
    @Param('order_id') orderId: string,
    @Body() body: UpdateOrderStatusDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'update_order_status' },
      {
        token: req.user.access_token,
        orderId,
        status: body.status,
        deliveryNotes: body.delivery_notes,
      },
    );
  }

  // GAP FIX, 2026-12-01: GET /shop/orders above is Pet-Owner-only (their
  // own order history) -- staff had PATCH .../status to update fulfillment
  // but no way to ever actually see the list of orders needing it. 'all'
  // is a literal, distinct-depth path segment from the plain 'orders'
  // route above (2 segments vs 1), so this doesn't risk the wildcard-param
  // registration-order gotcha documented elsewhere in this codebase.
  @Get('orders/all')
  @UseGuards(RolesGuard)
  @Roles(1, 2, 5)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Fetch every customer order, across all owners (staff only, paginated, page 1/20 by default)',
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  getAllOrders(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_all_orders' },
      { token: req.user.access_token, page, pageSize },
    );
  }

  // GAP FIX: Pet Owner self-cancellation — was previously unsupported (only
  // staff could change order status via the endpoint above). Blocked once the
  // order is already 'ready' (or later), since that means it's already been
  // dispatched/prepared for pickup and can no longer be pulled back.
  @Patch('orders/:order_id/cancel')
  @UseGuards(RolesGuard, ConfirmationGuard)
  @Roles(4)
  @RequiresConfirmation()
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Cancel your own order. Blocked once the order is already "ready" or later. Requires "confirmed": true in the body.',
  })
  @ApiResponse({ status: 200, type: CancelMyOrderResponseDto })
  cancelMyOrder(
    @Request() req: any,
    @Param('order_id') orderId: string,
    @Body() _body: ConfirmActionDto,
  ) {
    return this.inventoryClient.send(
      { cmd: 'cancel_my_order' },
      { token: req.user.access_token, ownerId: req.user.user_id, orderId },
    );
  }

  // =====================================
  // GAP FIX: Customer buying-pattern analytics (staff only). Computed live
  // from inventory.orders + inventory.order_items, no new table. Route order
  // matters here only in that these don't collide: /customers,
  // /customers/purchase-patterns, and /customers/:user_id/purchase-summary
  // all have different path-segment counts, so there's no ambiguity for
  // Nest's router regardless of declaration order.
  // =====================================
  @Get('customers')
  @UseGuards(RolesGuard)
  @Roles(1, 2)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'List every customer who has placed at least one order (staff only, paginated, page 1/20 by default)',
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetCustomerListResponseDto })
  getCustomerList(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_customer_list' },
      { token: req.user.access_token, page, pageSize },
    );
  }

  @Get('customers/purchase-patterns')
  @UseGuards(RolesGuard)
  @Roles(1, 2)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Dashboard overview of every customer's top 3 most-bought items (staff only)",
  })
  @ApiResponse({ status: 200, type: GetCustomerPurchasePatternsResponseDto })
  getCustomerPurchasePatterns(@Request() req: any) {
    return this.inventoryClient.send(
      { cmd: 'get_customer_purchase_patterns' },
      { token: req.user.access_token },
    );
  }

  @Get('customers/:user_id/purchase-summary')
  @UseGuards(RolesGuard)
  @Roles(1, 2)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Full buying-pattern drill-down for one specific customer (staff only)',
  })
  @ApiResponse({ status: 200, type: GetCustomerPurchaseSummaryResponseDto })
  getCustomerPurchaseSummary(
    @Request() req: any,
    @Param('user_id') userId: string,
  ) {
    return this.inventoryClient.send(
      { cmd: 'get_customer_purchase_summary' },
      { token: req.user.access_token, user_id: userId },
    );
  }
}
