import {
  Controller,
  Post,
  Patch,
  Delete,
  Get,
  Param,
  Body,
  UseGuards,
  Request,
  Inject,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import {
  RolesGuard,
  Roles,
  ConfirmationGuard,
  RequiresConfirmation,
} from '@app/common';
import { PromotionDto } from './dto/promotions/promotion.dto';
import { ReviewPromotionDto } from './dto/promotions/review-promotion.dto';
import {
  ListPromotionsResponseDto,
  SavePromotionResponseDto,
  DeletePromotionResponseDto,
  ArchivePromotionResponseDto,
  ReviewPromotionResponseDto,
} from './dto/promotions/promotion-responses.dto';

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
  @ApiOperation({
    summary: 'List all promotions (no auth required, public storefront route)',
  })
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
    return this.qrClient.send(
      { cmd: 'create_promotion' },
      {
        token: req.user.access_token,
        promotion: body,
        callerRoleId: req.user.role_id,
      },
    );
  }

  @Patch(':promotion_id')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: 'Update a promotion' })
  @ApiResponse({ status: 200, type: SavePromotionResponseDto })
  async updatePromotion(
    @Request() req: any,
    @Param('promotion_id') promotionId: string,
    @Body() body: PromotionDto,
  ) {
    return this.qrClient.send(
      { cmd: 'update_promotion' },
      {
        token: req.user.access_token,
        promotionId,
        promotion: body,
        callerRoleId: req.user.role_id,
      },
    );
  }

  // Business Owner-only -- same reasoning as booking's discount/review:
  // approving your own Manager-submitted promo is the point, but a
  // Manager approving their own submission would defeat the gate entirely.
  @Patch(':promotion_id/review')
  @ApiBearerAuth()
  @UseGuards(RolesGuard, ConfirmationGuard)
  @Roles(1) // Business Owner only
  @RequiresConfirmation()
  @ApiOperation({
    summary:
      'Business Owner: approve or reject a pending promotion. Requires "confirmed": true in the body.',
  })
  @ApiResponse({ status: 200, type: ReviewPromotionResponseDto })
  async reviewPromotion(
    @Request() req: any,
    @Param('promotion_id') promotionId: string,
    @Body() body: ReviewPromotionDto,
  ) {
    return this.qrClient.send(
      { cmd: 'review_promotion' },
      {
        token: req.user.access_token,
        promotionId,
        decision: body.decision,
        reason: body.reason,
      },
    );
  }

  @Delete(':promotion_id')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: 'Delete a promotion' })
  @ApiResponse({ status: 200, type: DeletePromotionResponseDto })
  async deletePromotion(
    @Request() req: any,
    @Param('promotion_id') promotionId: string,
  ) {
    return this.qrClient.send(
      { cmd: 'delete_promotion' },
      { token: req.user.access_token, promotionId },
    );
  }

  // GAP FIX: the FE's archive/restore was entirely local (promoArchiveStore)
  // on top of the public, unfiltered GET above — an "archived" promo was
  // never actually hidden from a real customer on a different device.
  // Staff-only listing: GET / above now filters to is_active, so staff
  // need this separate route to see (and restore) archived ones.
  @Get('all')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5)
  @ApiOperation({
    summary: 'Staff-only: list every promotion, including archived ones',
  })
  @ApiResponse({ status: 200, type: ListPromotionsResponseDto })
  async listAllPromotions() {
    return this.qrClient.send({ cmd: 'list_all_promotions' }, {});
  }

  @Patch(':promotion_id/archive')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5)
  @ApiOperation({
    summary:
      'Archive a promotion — hides it from the public list, does not delete it',
  })
  @ApiResponse({ status: 200, type: ArchivePromotionResponseDto })
  async archivePromotion(
    @Request() req: any,
    @Param('promotion_id') promotionId: string,
  ) {
    return this.qrClient.send(
      { cmd: 'archive_promotion' },
      { token: req.user.access_token, promotionId },
    );
  }

  @Patch(':promotion_id/restore')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 5)
  @ApiOperation({ summary: 'Restore a previously archived promotion' })
  @ApiResponse({ status: 200, type: ArchivePromotionResponseDto })
  async restorePromotion(
    @Request() req: any,
    @Param('promotion_id') promotionId: string,
  ) {
    return this.qrClient.send(
      { cmd: 'restore_promotion' },
      { token: req.user.access_token, promotionId },
    );
  }
}
