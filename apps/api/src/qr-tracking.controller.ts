import {
  Controller,
  Post,
  Patch,
  Get,
  Param,
  Body,
  Query,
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
  ApiQuery,
} from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { SubmitFeedbackDto } from './dto/qr-tracking/submit-feedback.dto';
import { DailyActivityDto } from './dto/qr-tracking/daily-activity.dto';
import { SlaComplianceDto } from './dto/qr-tracking/sla-compliance.dto';
import { ExecutiveDashboardDto } from './dto/qr-tracking/executive-dashboard.dto';
import { ScanKennelDto } from './dto/qr-tracking/scan-kennel.dto';
import { ReassignKennelDto } from './dto/qr-tracking/reassign-kennel.dto';
import { CheckOutBulkDto } from './dto/qr-tracking/check-out-bulk.dto';
import { LogActivityDto } from './dto/qr-tracking/log-activity.dto';
import { UpdateStatusDto } from './dto/qr-tracking/update-status.dto';
import { CreatePetDto } from './dto/qr-tracking/create-pet.dto';
import { UpdatePetDto } from './dto/qr-tracking/update-pet.dto';
import { GenerateQrDto } from './dto/qr-tracking/generate-qr.dto';
import { CheckInDto } from './dto/qr-tracking/check-in.dto';
import { CreateLiveUpdateDto } from './dto/qr-tracking/live-update.dto';
import {
  SetAiCheckSettingsDto,
  PostPhotoCheckResultDto,
  ReviewAiCheckDto,
} from './dto/qr-tracking/photo-ai-check.dto';
import {
  SubmitFeedbackResponseDto,
  GetFeedbackResponseDto,
  GetDailyActivityResponseDto,
  GetSlaComplianceResponseDto,
  GetPhotoTaskComplianceResponseDto,
  GetExecutiveDashboardResponseDto,
  ScanKennelResponseDto,
  LogActivityResponseDto,
  UpdateStatusResponseDto,
  GetActivityFeedResponseDto,
  CreatePetResponseDto,
  GetMyPetsResponseDto,
  GenerateQrResponseDto,
  LookupQrResponseDto,
  ProcessCheckInResponseDto,
  CheckOutKennelResponseDto,
  ReassignKennelResponseDto,
  CheckOutBulkResponseDto,
  GetKennelListResponseDto,
  GetAllPetsResponseDto,
  DeactivatePetResponseDto,
  UpdatePetResponseDto,
  CreateLiveUpdateResponseDto,
  PhotoAiSettingsResponseDto,
  SetPhotoAiSettingsResponseDto,
  PostPhotoCheckResultResponseDto,
  GetAiCheckQueueResponseDto,
  ReviewAiCheckResponseDto,
  GetAiCheckReportResponseDto,
  ListLiveUpdatesWithAiCheckResponseDto,
} from './dto/qr-tracking/qr-tracking-responses.dto';

@ApiTags('QR Tracking')
@ApiBearerAuth()
@Controller() // Base route for absolute precision
@UseGuards(RolesGuard)
export class QrGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  // =====================================
  // SPRINT 6: FEEDBACK SYSTEM
  // =====================================
  @Post('feedback')
  @Roles(1, 2, 4) // Pet Owner (self), Front Desk/Business Owner (on_behalf_of_owner_id only — see SubmitFeedbackDto)
  @ApiOperation({
    summary:
      'Submit feedback for a completed service request. The caller must own the booking, unless Front Desk/Business Owner supplies on_behalf_of_owner_id matching the real owner.',
  })
  @ApiResponse({ status: 201, type: SubmitFeedbackResponseDto })
  async submitFeedback(@Request() req: any, @Body() body: SubmitFeedbackDto) {
    return this.qrClient.send(
      { cmd: 'submit_feedback' },
      { token: req.user.access_token, roleId: req.user.role_id, ...body },
    );
  }

  @Get('feedback')
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager — RLS on qr_tracking.feedback already allows this read, confirmed live
  @ApiOperation({
    summary: 'Fetch aggregated feedback for the admin dashboard',
  })
  @ApiQuery({ name: 'limit', required: false, example: 50 })
  @ApiResponse({ status: 200, type: GetFeedbackResponseDto })
  async getFeedback(@Request() req: any, @Query('limit') limit?: number) {
    return this.qrClient.send(
      { cmd: 'get_feedback' },
      { token: req.user.access_token, limit: limit || 50 },
    );
  }

  // =====================================
  // SPRINT 6: REPORTS & DASHBOARD
  // =====================================
  @Post('reports/daily-activity')
  @Roles(1, 2)
  @ApiOperation({
    summary: 'Fetch all logged activities/statuses for a specific day',
  })
  @ApiResponse({ status: 201, type: GetDailyActivityResponseDto })
  async getDailyActivity(@Request() req: any, @Body() body: DailyActivityDto) {
    return this.qrClient.send(
      { cmd: 'get_daily_activity' },
      { token: req.user.access_token, target_date: body.target_date },
    );
  }

  @Post('reports/sla-compliance')
  @Roles(1, 2)
  @ApiOperation({ summary: 'Calculate monthly ITIL SLA compliance metrics' })
  @ApiResponse({ status: 201, type: GetSlaComplianceResponseDto })
  async getSlaCompliance(@Request() req: any, @Body() body: SlaComplianceDto) {
    return this.qrClient.send(
      { cmd: 'get_sla_compliance' },
      { token: req.user.access_token, month: body.month, year: body.year },
    );
  }

  // Separate metric, not an extension of the one above -- see
  // qr-tracking.service.ts's getPhotoTaskCompliance header comment. Same
  // role scope as the existing SLA report, same request shape (reuses
  // SlaComplianceDto -- identical month/year fields, no reason for a
  // second near-identical DTO).
  @Post('reports/photo-task-compliance')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      'Per-booking compliance: was a real Live Update photo sent for the one "update" routine step every booking generates',
  })
  @ApiResponse({ status: 201, type: GetPhotoTaskComplianceResponseDto })
  async getPhotoTaskCompliance(
    @Request() req: any,
    @Body() body: SlaComplianceDto,
  ) {
    return this.qrClient.send(
      { cmd: 'get_photo_task_compliance' },
      { token: req.user.access_token, month: body.month, year: body.year },
    );
  }

  @Post('dashboard/executive')
  @Roles(1, 5) // Business Owner (full payload), Manager (operational fields only — see getExecutiveDashboard's own role check)
  @ApiOperation({
    summary:
      'Fetch aggregated executive business health metrics. Manager gets the operational overview only; monthly_revenue_trend/revenue_breakdown/top_products are Business-Owner-only, even for a Manager token.',
  })
  @ApiResponse({ status: 201, type: GetExecutiveDashboardResponseDto })
  async getExecutiveDashboard(
    @Request() req: any,
    @Body() body: ExecutiveDashboardDto,
  ) {
    return this.qrClient.send(
      { cmd: 'get_executive_dashboard' },
      {
        token: req.user.access_token,
        roleId: req.user.role_id,
        month: body.month,
        year: body.year,
      },
    );
  }

  // =====================================
  // SPRINT 5 & SPRINT 2 ENDPOINTS
  // =====================================
  @Post('tracking/scan-kennel')
  @Roles(1, 2, 3)
  @ApiOperation({
    summary:
      'Resolve a scanned kennel QR to the assigned pet/owner/service request',
  })
  @ApiResponse({ status: 201, type: ScanKennelResponseDto })
  async scanKennel(@Request() req: any, @Body() body: ScanKennelDto) {
    return this.qrClient.send(
      { cmd: 'scan_kennel' },
      { token: req.user.access_token, ...body },
    );
  }

  @Post('tracking/activity')
  @Roles(1, 2, 3)
  @ApiOperation({
    summary: 'Log a quick-tap staff activity (e.g. Fed, Potty Break)',
  })
  @ApiResponse({ status: 201, type: LogActivityResponseDto })
  async logActivity(@Request() req: any, @Body() body: LogActivityDto) {
    return this.qrClient.send(
      { cmd: 'log_activity' },
      { token: req.user.access_token, ...body },
    );
  }

  @Patch('tracking/status')
  @Roles(1, 2, 3)
  @ApiOperation({
    summary: 'Update the ITIL pipeline status of a service request',
  })
  @ApiResponse({ status: 200, type: UpdateStatusResponseDto })
  async updateStatus(@Request() req: any, @Body() body: UpdateStatusDto) {
    return this.qrClient.send(
      { cmd: 'update_status' },
      { token: req.user.access_token, ...body },
    );
  }

  @Get('tracking/feed/:pet_id')
  @Roles(1, 2, 4)
  @ApiOperation({ summary: "Fetch a pet's historical activity feed" })
  @ApiResponse({ status: 200, type: GetActivityFeedResponseDto })
  async getActivityFeed(@Request() req: any, @Param('pet_id') petId: string) {
    return this.qrClient.send(
      { cmd: 'get_activity_feed' },
      { token: req.user.access_token, pet_id: petId },
    );
  }

  // =====================================
  // LIVE UPDATES
  // Image-only (confirmed business decision) -- "media" is a base64 data
  // URL, same shape LiveCameraCapture.jsx already produces for a photo.
  // =====================================

  @Post('tracking/live-updates')
  @Roles(3) // Attendant/Groomer
  @ApiOperation({
    summary: 'Send a live photo update to the owner for a checked-in pet',
  })
  @ApiResponse({ status: 201, type: CreateLiveUpdateResponseDto })
  async createLiveUpdate(
    @Request() req: any,
    @Body() body: CreateLiveUpdateDto,
  ) {
    return this.qrClient.send(
      { cmd: 'create_live_update' },
      {
        token: req.user.access_token,
        bookingId: body.booking_id,
        petId: body.pet_id,
        title: body.title,
        caption: body.caption,
        mediaBase64: body.media,
        mime: body.mime,
      },
    );
  }

  @Get('tracking/live-updates/:pet_id')
  @Roles(1, 2, 3, 4) // Business Owner, Front Desk, Attendant/Groomer, Pet Owner (own pet)
  @ApiOperation({
    summary:
      "Fetch a pet's live photo updates. Business Owner/Front Desk additionally get each item's ai_check verdict (roles 3/4 never do).",
  })
  @ApiResponse({ status: 200, type: ListLiveUpdatesWithAiCheckResponseDto })
  async listLiveUpdatesForPet(
    @Request() req: any,
    @Param('pet_id') petId: string,
  ) {
    return this.qrClient.send(
      { cmd: 'list_live_updates_for_pet_with_ai_check' },
      { token: req.user.access_token, petId, roleId: req.user.role_id },
    );
  }

  // =====================================
  // PHOTO AI CHECK
  // AI verification of attendant Live Update photos (post-moderation only --
  // the photo is already delivered to the owner before any of this runs;
  // nothing here can delay, block, or alter that). Verdicts are owned by
  // this backend; Capstone-AI's worker only ever reports what it saw via
  // the result route below, authenticated as its own dedicated Front Desk
  // service account. Visible to roles 1/2 only (D5) -- enforced both by
  // @Roles() here and again inside the service layer itself.
  // =====================================

  @Get('tracking/live-updates/ai-check/settings')
  @Roles(1, 2)
  @ApiOperation({
    summary: 'Fetch the current Photo AI Check mode (off/shadow/on)',
  })
  @ApiResponse({ status: 200, type: PhotoAiSettingsResponseDto })
  async getAiCheckSettings() {
    return this.qrClient.send({ cmd: 'get_ai_check_settings' }, {});
  }

  @Post('tracking/live-updates/ai-check/settings')
  @Roles(1) // Business Owner only
  @ApiOperation({
    summary:
      'Set the Photo AI Check mode (off/shadow/on) -- Business Owner only',
  })
  @ApiResponse({ status: 201, type: SetPhotoAiSettingsResponseDto })
  async setAiCheckSettings(
    @Request() req: any,
    @Body() body: SetAiCheckSettingsDto,
  ) {
    return this.qrClient.send(
      { cmd: 'set_ai_check_settings' },
      { token: req.user.access_token, mode: body.mode },
    );
  }

  // Polled by the Capstone-AI worker every ~60s. Returns a BARE ARRAY, not
  // {success, data} -- confirmed against that repo's already-built poller.py/
  // schemas.py, which parse this response as-is via a strict pydantic model.
  @Get('tracking/live-updates/ai-check/pending')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      '[Worker] Fetch Live Update photos awaiting an AI check. Bare array response (not wrapped in success/data) -- consumed directly by the Capstone-AI worker.',
  })
  @ApiQuery({ name: 'limit', required: false, example: 10 })
  async getPendingPhotoChecks(@Query('limit') limit?: string) {
    return this.qrClient.send(
      { cmd: 'get_pending_photo_checks' },
      { limit: limit ? Number(limit) : undefined },
    );
  }

  // Posted by the Capstone-AI worker, with Idempotency-Key: photo-check:<update_id>
  // (handled entirely by the existing global IdempotencyInterceptor -- no new
  // idempotency code needed here).
  @Post('tracking/live-updates/ai-check/result')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      '[Worker] Submit a raw AI verdict for one Live Update photo. The backend maps it to a status band and decides whether to notify -- the worker never computes either.',
  })
  @ApiResponse({ status: 201, type: PostPhotoCheckResultResponseDto })
  async postPhotoCheckResult(@Body() body: PostPhotoCheckResultDto) {
    return this.qrClient.send({ cmd: 'post_photo_check_result' }, body);
  }

  @Get('tracking/live-updates/ai-check/queue')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      'Fetch the Photo Checks review queue (paginated, filterable by status/date range)',
  })
  @ApiQuery({ name: 'status', required: false, example: 'flagged' })
  @ApiQuery({ name: 'from', required: false, example: '2026-01-01' })
  @ApiQuery({ name: 'to', required: false, example: '2026-12-31' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetAiCheckQueueResponseDto })
  async getAiCheckQueue(
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.qrClient.send(
      { cmd: 'get_ai_check_queue' },
      { status, from, to, page, pageSize },
    );
  }

  @Patch('tracking/live-updates/ai-check/:update_id/review')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      'Mark a reviewed Photo Check as a confirmed issue or a false alarm',
  })
  @ApiResponse({ status: 200, type: ReviewAiCheckResponseDto })
  async reviewAiCheck(
    @Request() req: any,
    @Param('update_id') updateId: string,
    @Body() body: ReviewAiCheckDto,
  ) {
    return this.qrClient.send(
      { cmd: 'review_ai_check' },
      {
        token: req.user.access_token,
        update_id: updateId,
        review_outcome: body.review_outcome,
      },
    );
  }

  @Get('tracking/live-updates/ai-check/report')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      'Summary stats for the Photo Checks panel (counts by status, confirmed issues vs. false alarms)',
  })
  @ApiQuery({ name: 'from', required: false, example: '2026-01-01' })
  @ApiQuery({ name: 'to', required: false, example: '2026-12-31' })
  @ApiResponse({ status: 200, type: GetAiCheckReportResponseDto })
  async getAiCheckReport(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.qrClient.send({ cmd: 'get_ai_check_report' }, { from, to });
  }

  @Post('qr-tracking/core/pets') // Preserving your exact gap-fix path from earlier
  @Roles(1, 2, 4)
  @ApiOperation({ summary: 'Create a new pet profile' })
  @ApiResponse({ status: 201, type: CreatePetResponseDto })
  async createPet(@Request() req: any, @Body() petData: CreatePetDto) {
    return this.qrClient.send(
      { cmd: 'create_pet' },
      {
        token: req.user.access_token,
        callerId: req.user.user_id,
        roleId: req.user.role_id,
        ...petData,
      },
    );
  }

  @Get('qr-tracking/core/pets') // GAP FIX: list the logged-in Pet Owner's own pets (real UUIDs)
  @Roles(1, 2, 4)
  @ApiOperation({
    summary:
      "Fetch the logged-in Pet Owner's own pets (paginated, page 1/20 by default)",
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetMyPetsResponseDto })
  async getMyPets(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.qrClient.send(
      { cmd: 'get_my_pets' },
      {
        token: req.user.access_token,
        ownerId: req.user.user_id,
        page,
        pageSize,
      },
    );
  }

  // GAP FIX: "Delete Pet" was local-only on the FE — no backend call
  // existed. Soft-delete (is_active = false, same approach as staff
  // accounts) rather than a hard delete, since a pet likely has real
  // booking/tracking history that shouldn't be orphaned. Same route
  // shape as PATCH /auth/accounts/:user_id/deactivate. Pet Owner only —
  // ownership is verified server-side, not just trusted from the token.
  @Patch('qr-tracking/core/pets/:pet_id/deactivate')
  @Roles(4)
  @ApiOperation({ summary: 'Soft-delete (deactivate) your own pet profile' })
  @ApiResponse({ status: 200, type: DeactivatePetResponseDto })
  deactivatePet(@Request() req: any, @Param('pet_id') petId: string) {
    return this.qrClient.send(
      { cmd: 'deactivate_pet' },
      { token: req.user.access_token, petId },
    );
  }

  // GAP FIX: "Edit Pet" had no real update endpoint — MyPetPage.jsx's save
  // handler was calling the create endpoint unconditionally for edits too,
  // silently minting a duplicate pet row instead of updating the original.
  // Pet Owner only, same ownership-verification pattern as deactivate above
  // (not just trusted from the token) — not the create endpoint's broader
  // staff-on-behalf-of actor model, since this fixes a Pet Owner
  // self-service flow specifically.
  @Patch('qr-tracking/core/pets/:pet_id')
  @Roles(4)
  @ApiOperation({
    summary:
      'Update fields on your own existing pet profile (partial update — only sent fields change)',
  })
  @ApiResponse({ status: 200, type: UpdatePetResponseDto })
  updatePet(
    @Request() req: any,
    @Param('pet_id') petId: string,
    @Body() petData: UpdatePetDto,
  ) {
    return this.qrClient.send(
      { cmd: 'update_pet' },
      { token: req.user.access_token, petId, ...petData },
    );
  }

  // GAP FIX: get_my_pets is hardcoded to the caller's own owner_id, so it's
  // functionally empty for staff even though roles 1/2 were allowed to
  // call it — confirmed in qr-tracking.service.ts (.eq('owner_id', ...)).
  // Rather than altering that existing, already-working Pet Owner route, this
  // is a new, separate staff-only endpoint. Manager (5) needs it for the
  // Pet Profiles tab; Front Desk/Attendant/Groomer (2,3) get it too since
  // they already see individual pet profiles via scan flows — only Pet
  // Owner (4) is excluded, same as every other staff-wide listing.
  @Get('qr-tracking/core/pets/all')
  @Roles(1, 2, 3, 5)
  @ApiOperation({
    summary:
      'Staff: list pets across every owner, with owner name/contact (paginated, searchable by pet name/species/breed/owner name)',
  })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetAllPetsResponseDto })
  async getAllPets(
    @Request() req: any,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.qrClient.send(
      { cmd: 'get_all_pets' },
      { token: req.user.access_token, search, page, pageSize },
    );
  }

  @Post('tracking/generate')
  @Roles(1, 2, 4) // Business Owner/Front Desk can generate for any pet; Pet Owner (4) is scoped to their own pet only via RLS (db/12) — this is the real flow MyPetPage.jsx already calls right after registerPet()
  @ApiOperation({
    summary:
      'Generate a QR code for a pet. Staff can target any pet; Pet Owner is restricted to their own.',
  })
  @ApiResponse({ status: 201, type: GenerateQrResponseDto })
  async generateQr(@Request() req: any, @Body() body: GenerateQrDto) {
    return this.qrClient.send(
      { cmd: 'generate_qr' },
      { token: req.user.access_token, petId: body.pet_id },
    );
  }

  @Get('tracking/lookup/:qr_string')
  @Roles(1, 2, 3)
  @ApiOperation({ summary: 'Look up a pet profile by scanned QR string' })
  @ApiResponse({ status: 200, type: LookupQrResponseDto })
  async lookupQr(@Request() req: any, @Param('qr_string') qrString: string) {
    return this.qrClient.send(
      { cmd: 'lookup_qr' },
      { token: req.user.access_token, qrString },
    );
  }

  @Post('tracking/check-in')
  @Roles(1, 2)
  @ApiOperation({ summary: 'Process end-to-end master check-in for a pet' })
  @ApiResponse({ status: 201, type: ProcessCheckInResponseDto })
  async processCheckIn(@Request() req: any, @Body() body: CheckInDto) {
    return this.qrClient.send(
      { cmd: 'process_check_in' },
      {
        token: req.user.access_token,
        qrString: body.qr_string,
        serviceRequestId: body.service_request_id,
      },
    );
  }

  // GAP FIX: explicit, separate check-out — releases the kennel occupied at
  // check-in. Deliberately its own endpoint, not a side effect of payment or
  // status-update — see today's session discussion for why. Reuses
  // ScanKennelDto (same shape: a scanned kennel_id) rather than a new DTO.
  @Post('tracking/check-out')
  @Roles(1, 2)
  @ApiOperation({
    summary:
      'Check out a pet, releasing their kennel back to available. Rejects an already-available kennel.',
  })
  @ApiResponse({ status: 201, type: CheckOutKennelResponseDto })
  async checkOutKennel(@Request() req: any, @Body() body: ScanKennelDto) {
    return this.qrClient.send(
      { cmd: 'check_out_kennel' },
      { token: req.user.access_token, kennel_id: body.kennel_id },
    );
  }

  // GAP FIX: check-in has always auto-assigned a kennel with no way to
  // change it after the fact. Front Desk only (business decision) -- 3
  // path segments, deliberately distinct from GET tracking/kennels'
  // depth, per this project's own route-registration-order rule.
  @Post('tracking/kennels/reassign')
  @Roles(2)
  @ApiOperation({
    summary:
      "Move a checked-in pet to a different kennel, overriding the automatic assignment made at check-in.",
  })
  @ApiResponse({ status: 201, type: ReassignKennelResponseDto })
  async reassignKennel(@Request() req: any, @Body() body: ReassignKennelDto) {
    return this.qrClient.send(
      { cmd: 'reassign_kennel' },
      {
        token: req.user.access_token,
        from_kennel_id: body.from_kennel_id,
        to_kennel_id: body.to_kennel_id,
      },
    );
  }

  // GAP FIX: a real shared test environment went down after accumulated
  // test check-ins exhausted all 23 real kennels with no way to clear them
  // except N sequential calls to the single check-out above. Business
  // Owner only -- this is ops/cleanup tooling (meant to be called directly,
  // e.g. from a test-suite teardown script), not a Front Desk daily action,
  // so it's deliberately narrower than check-out's own @Roles(1, 2).
  @Post('tracking/check-out-bulk')
  @Roles(1)
  @ApiOperation({
    summary:
      'Business Owner only: release multiple kennels in one call. Best-effort per kennel -- an already-available or not-found id does not abort the rest of the batch.',
  })
  @ApiResponse({ status: 201, type: CheckOutBulkResponseDto })
  async checkOutKennelBulk(@Request() req: any, @Body() body: CheckOutBulkDto) {
    return this.qrClient.send(
      { cmd: 'check_out_kennel_bulk' },
      { token: req.user.access_token, kennel_ids: body.kennel_ids },
    );
  }

  // GAP FIX: lists individual kennels (kennel_id, species, status), not
  // just aggregate counts — lets staff find a specific stuck-occupied
  // kennel to release via check-out above.
  @Get('tracking/kennels')
  @Roles(1, 2, 3)
  @ApiOperation({
    summary:
      'List individual kennels, optionally filtered by status (e.g. occupied), paginated',
  })
  @ApiQuery({ name: 'status', required: false, example: 'occupied' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'page_size', required: false, example: 20 })
  @ApiResponse({ status: 200, type: GetKennelListResponseDto })
  async getKennelList(
    @Request() req: any,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    return this.qrClient.send(
      { cmd: 'get_kennel_list' },
      { token: req.user.access_token, status, page, pageSize },
    );
  }
}
