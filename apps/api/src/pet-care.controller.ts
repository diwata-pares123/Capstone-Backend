import {
  Controller,
  Post,
  Patch,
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
import { RolesGuard, Roles } from '@app/common';
import { RecordWeighInDto } from './dto/pet-care/record-weigh-in.dto';
import { FeedingInstructionsDto } from './dto/pet-care/feeding-instructions.dto';
import { FoodSupplyDto } from './dto/pet-care/food-supply.dto';
import { AddGroomingRecommendationDto } from './dto/pet-care/add-grooming-recommendation.dto';
import {
  WeighInResponseDto,
  FeedingInstructionsResponseDto,
  FoodSupplyResponseDto,
  ListFoodAlertsResponseDto,
  AddGroomingRecommendationResponseDto,
  ListGroomingRecommendationsResponseDto,
} from './dto/pet-care/pet-care-responses.dto';

// Thin proxy to the QR Tracking microservice, same "ownerless feature"
// pattern as everything else this session. Mirrors the FE's own 3
// separate local stores (weigh-ins, feeding instructions, food supply)
// exactly. Own controller/prefix to avoid any route collision, same
// lesson learned from cash-tally.controller.ts.
@ApiTags('Pet Care')
@ApiBearerAuth()
@Controller('pet-care')
@UseGuards(RolesGuard)
export class PetCareGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  @Post(':pet_id/weigh-in')
  @Roles(3)
  @ApiOperation({ summary: 'Record a weigh-in for a pet' })
  @ApiResponse({ status: 201, type: WeighInResponseDto })
  async recordWeighIn(
    @Request() req: any,
    @Param('pet_id') petId: string,
    @Body() body: RecordWeighInDto,
  ) {
    return this.qrClient.send(
      { cmd: 'record_weigh_in' },
      { recordedBy: req.user.user_id, petId, weightKg: body.weight_kg },
    );
  }

  // GAP FIX: confirmed live by the FE AI — Pet Owner got 403 reading their
  // own pet's weigh-in, despite feeding-instructions (below) already
  // allowing the owner's own-pet case. Role 4 added; ownership is enforced
  // server-side (qr-tracking.service.ts), not just by the role check,
  // since a pet_id alone doesn't prove it's the caller's own pet.
  @Get(':pet_id/weigh-in')
  @Roles(1, 2, 3, 4, 5)
  @ApiOperation({
    summary:
      "Get a pet's latest weigh-in — staff see any pet, the Pet Owner only their own (verified server-side)",
  })
  @ApiResponse({ status: 200, type: WeighInResponseDto })
  async getLatestWeighIn(@Request() req: any, @Param('pet_id') petId: string) {
    return this.qrClient.send(
      { cmd: 'get_latest_weigh_in' },
      { petId, callerId: req.user.user_id, roleId: req.user.role_id },
    );
  }

  @Post(':pet_id/feeding-instructions')
  @Roles(3, 4)
  @ApiOperation({
    summary:
      "Set a pet's feeding instructions — staff recording it, or the Pet Owner for their own pet (verified server-side)",
  })
  @ApiResponse({ status: 201, type: FeedingInstructionsResponseDto })
  async setFeedingInstructions(
    @Request() req: any,
    @Param('pet_id') petId: string,
    @Body() body: FeedingInstructionsDto,
  ) {
    return this.qrClient.send(
      { cmd: 'set_feeding_instructions' },
      {
        recordedBy: req.user.user_id,
        roleId: req.user.role_id,
        petId,
        foodName: body.food_name,
        gramsPerMeal: body.grams_per_meal,
        mealsPerDay: body.meals_per_day,
      },
    );
  }

  // GAP FIX: this read had no ownership check at all despite role 4
  // already being allowed — any Pet Owner could pass any pet_id and read
  // another owner's pet's feeding instructions. Now forwards the caller's
  // identity so the service can enforce it, same as the weigh-in/
  // food-supply fixes above.
  @Get(':pet_id/feeding-instructions')
  @Roles(1, 2, 3, 4, 5)
  @ApiOperation({
    summary:
      "Get a pet's feeding instructions — staff see any pet, the Pet Owner only their own (verified server-side)",
  })
  @ApiResponse({ status: 200, type: FeedingInstructionsResponseDto })
  async getFeedingInstructions(
    @Request() req: any,
    @Param('pet_id') petId: string,
  ) {
    return this.qrClient.send(
      { cmd: 'get_feeding_instructions' },
      { petId, callerId: req.user.user_id, roleId: req.user.role_id },
    );
  }

  @Post(':pet_id/food-supply')
  @Roles(3)
  @ApiOperation({
    summary:
      "Record a pet's remaining food count. Triggers a low-food alert to Front Desk and the owner if projected days left drops to 2 or fewer.",
  })
  @ApiResponse({ status: 201, type: FoodSupplyResponseDto })
  async setFoodSupply(
    @Request() req: any,
    @Param('pet_id') petId: string,
    @Body() body: FoodSupplyDto,
  ) {
    return this.qrClient.send(
      { cmd: 'set_food_supply' },
      {
        recordedBy: req.user.user_id,
        petId,
        foodName: body.food_name,
        foodLeftGrams: body.food_left_grams,
        gramsPerDay: body.grams_per_day,
      },
    );
  }

  // GAP FIX: same confirmed-live gap as weigh-in above — Pet Owner 403'd
  // on their own pet's food supply. Role 4 added, ownership enforced
  // server-side.
  @Get(':pet_id/food-supply')
  @Roles(1, 2, 3, 4, 5)
  @ApiOperation({
    summary:
      "Get a pet's current food supply record — staff see any pet, the Pet Owner only their own (verified server-side)",
  })
  @ApiResponse({ status: 200, type: FoodSupplyResponseDto })
  async getFoodSupply(@Request() req: any, @Param('pet_id') petId: string) {
    return this.qrClient.send(
      { cmd: 'get_food_supply' },
      { petId, callerId: req.user.user_id, roleId: req.user.role_id },
    );
  }

  @Patch(':pet_id/food-supply/notified')
  @Roles(1, 2, 5)
  @ApiOperation({
    summary: 'Mark that the owner has been told their pet is low on food',
  })
  @ApiResponse({ status: 200, type: FoodSupplyResponseDto })
  async markFoodAlertNotified(
    @Request() req: any,
    @Param('pet_id') petId: string,
  ) {
    return this.qrClient.send(
      { cmd: 'mark_food_alert_notified' },
      { petId, notifiedBy: req.user.user_id },
    );
  }

  @Get('food-alerts')
  @Roles(1, 2, 3, 5)
  @ApiOperation({
    summary:
      'List every pet currently at or under the low-food threshold, soonest first',
  })
  @ApiResponse({ status: 200, type: ListFoodAlertsResponseDto })
  async getFoodAlerts() {
    return this.qrClient.send({ cmd: 'get_food_alerts' }, {});
  }

  // GAP FIX: GroomingNotesPanel.jsx's groomer recommendations
  // (getGroomingRecommendations/addGroomingRecommendation) used to live
  // entirely in groomingStore.js (localStorage) — never reached the
  // backend, so nothing persisted past the groomer's own browser.
  // Staff-only, by design decision — Pet Owner has no route here (role 4
  // omitted from both), unlike the owner-visible pet-care records above.
  @Post(':pet_id/grooming-recommendations')
  @Roles(3)
  @ApiOperation({ summary: "Add a groomer recommendation for a pet's care" })
  @ApiResponse({ status: 201, type: AddGroomingRecommendationResponseDto })
  async addGroomingRecommendation(
    @Request() req: any,
    @Param('pet_id') petId: string,
    @Body() body: AddGroomingRecommendationDto,
  ) {
    return this.qrClient.send(
      { cmd: 'add_grooming_recommendation' },
      {
        petId,
        groomerId: req.user.user_id,
        text: body.text,
        nextVisit: body.next_visit,
      },
    );
  }

  @Get(':pet_id/grooming-recommendations')
  @Roles(1, 2, 3, 5)
  @ApiOperation({ summary: "List groomer recommendations for a pet, newest first" })
  @ApiResponse({ status: 200, type: ListGroomingRecommendationsResponseDto })
  async listGroomingRecommendations(@Param('pet_id') petId: string) {
    return this.qrClient.send(
      { cmd: 'list_grooming_recommendations' },
      { petId },
    );
  }
}
