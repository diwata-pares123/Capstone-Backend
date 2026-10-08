import { Controller, Post, Patch, Delete, Get, Param, Body, UseGuards, Request, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { PromotionDto } from './dto/promotions/promotion.dto';
import { ListPromotionsResponseDto, SavePromotionResponseDto, DeletePromotionResponseDto } from './dto/promotions/promotion-responses.dto';

// Replaces Capstone-Frontend's hooks/usePromotions.js (localStorage only).
// No class-level @UseGuards — same reasoning as shop.controller.ts's
// public catalog route: GET is a public storefront route (LandingPage.jsx
// already shows promotions to logged-out visitors today), while write
// routes are individually guarded.
@ApiTags('Promotions')
@Controller('promotions')
export class PromotionsGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Get()
  @ApiOperation({ summary: 'List all promotions (no auth required, public storefront route)' })
  @ApiResponse({ status: 200, type: ListPromotionsResponseDto })
  async listPromotions() {
    return this.qrClient.send({ cmd: 'list_promotions' }, {});
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: 'Create a promotion' })
  @ApiResponse({ status: 201, type: SavePromotionResponseDto })
  async createPromotion(@Request() req: any, @Body() body: PromotionDto) {
    return this.qrClient.send({ cmd: 'create_promotion' }, { token: req.user.access_token, promotion: body });
  }

  @Patch(':promotion_id')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: 'Update a promotion' })
  @ApiResponse({ status: 200, type: SavePromotionResponseDto })
  async updatePromotion(@Request() req: any, @Param('promotion_id') promotionId: string, @Body() body: PromotionDto) {
    return this.qrClient.send({ cmd: 'update_promotion' }, { token: req.user.access_token, promotionId, promotion: body });
  }

  @Delete(':promotion_id')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: 'Delete a promotion' })
  @ApiResponse({ status: 200, type: DeletePromotionResponseDto })
  async deletePromotion(@Request() req: any, @Param('promotion_id') promotionId: string) {
    return this.qrClient.send({ cmd: 'delete_promotion' }, { token: req.user.access_token, promotionId });
  }
}
