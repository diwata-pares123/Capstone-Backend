import {
  Controller,
  Post,
  Patch,
  Delete,
  Get,
  Put,
  Param,
  Body,
  Query,
  UseGuards,
  Request,
  Inject,
  HttpCode,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { CareTaskDto } from './dto/facility/care-task.dto';
import { CareCompletionDto } from './dto/facility/care-completion.dto';
import { RoutineCompletionDto } from './dto/facility/routine-completion.dto';
import { SaveBelongingsDto } from './dto/facility/belongings.dto';
import {
  ListCareTasksResponseDto,
  SaveCareTaskResponseDto,
  DeleteCareTaskResponseDto,
  ListCareCompletionsResponseDto,
  SetCareCompletionResponseDto,
  ListRoutineCompletionsResponseDto,
  SetRoutineCompletionResponseDto,
  GetRoutineTaxonomyResponseDto,
  GetBelongingsResponseDto,
  GetBelongingsBulkResponseDto,
  SaveBelongingsResponseDto,
} from './dto/facility/facility-responses.dto';

// Replaces Capstone-Frontend/frontend/src/utils/facilityCareStore.js and
// utils/belongingsStore.js (both currently localStorage-only — each file's
// own header comment says "kept in localStorage until the backend has an
// endpoint for it"). Field names and shapes match those two files
// directly; this is a new feature area, not a change to existing booking/
// inventory/qr-tracking logic. Reuses the QR Tracking microservice rather
// than standing up a new one.
@ApiTags('Facility')
@ApiBearerAuth()
@Controller('facility')
@UseGuards(RolesGuard)
export class FacilityGatewayController {
  constructor(
    @Inject('QR_SERVICE') private readonly qrClient: ClientProxy,
    @Inject('BOOKING_SERVICE') private readonly bookingClient: ClientProxy,
  ) {}

  // =====================================
  // FACILITY CARE SCHEDULE
  // =====================================

  @Get('care-tasks')
  @Roles(2, 3, 5) // Front Desk, Attendant/Groomer, Manager
  @ApiOperation({
    summary:
      'List the recurring facility care task definitions (disinfection, sanitation, aircon, feeding, potty_break, cctv_checkin)',
  })
  @ApiResponse({ status: 200, type: ListCareTasksResponseDto })
  async listCareTasks(@Request() req: any) {
    return this.qrClient.send(
      { cmd: 'list_care_tasks' },
      { token: req.user.access_token },
    );
  }

  @Post('care-tasks')
  @Roles(2, 5) // Front Desk, Manager
  @ApiOperation({ summary: 'Create a facility care task definition' })
  @ApiResponse({ status: 201, type: SaveCareTaskResponseDto })
  async createCareTask(@Request() req: any, @Body() body: CareTaskDto) {
    return this.qrClient.send(
      { cmd: 'create_care_task' },
      { token: req.user.access_token, task: body },
    );
  }

  @Patch('care-tasks/:task_id')
  @Roles(2, 5) // Front Desk, Manager
  @ApiOperation({ summary: 'Update a facility care task definition' })
  @ApiResponse({ status: 200, type: SaveCareTaskResponseDto })
  async updateCareTask(
    @Request() req: any,
    @Param('task_id') taskId: string,
    @Body() body: CareTaskDto,
  ) {
    return this.qrClient.send(
      { cmd: 'update_care_task' },
      { token: req.user.access_token, taskId, task: body },
    );
  }

  @Delete('care-tasks/:task_id')
  @Roles(2, 5) // Front Desk, Manager
  @ApiOperation({ summary: 'Delete a facility care task definition' })
  @ApiResponse({ status: 200, type: DeleteCareTaskResponseDto })
  async deleteCareTask(@Request() req: any, @Param('task_id') taskId: string) {
    return this.qrClient.send(
      { cmd: 'delete_care_task' },
      { token: req.user.access_token, taskId },
    );
  }

  @Get('care-completions')
  @Roles(2, 3, 5) // Front Desk, Attendant/Groomer, Manager
  @ApiOperation({
    summary:
      "Fetch completion records for a date range (the FE's week view queries one range at a time)",
  })
  @ApiQuery({
    name: 'from',
    required: true,
    example: '2026-10-05',
    description: 'YYYY-MM-DD',
  })
  @ApiQuery({
    name: 'to',
    required: true,
    example: '2026-10-11',
    description: 'YYYY-MM-DD',
  })
  @ApiResponse({ status: 200, type: ListCareCompletionsResponseDto })
  async listCareCompletions(
    @Request() req: any,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.qrClient.send(
      { cmd: 'list_care_completions' },
      { token: req.user.access_token, from, to },
    );
  }

  @Post('care-completions')
  @HttpCode(200) // state-set, not resource-creation — done:false actually deletes a row, so 201 Created would be wrong
  @Roles(2, 3, 5) // Front Desk, Attendant/Groomer, Manager
  @ApiOperation({
    summary:
      'Mark one task occurrence done or undone (done:false removes the completion record)',
  })
  @ApiResponse({ status: 200, type: SetCareCompletionResponseDto })
  async setCareCompletion(
    @Request() req: any,
    @Body() body: CareCompletionDto,
  ) {
    return this.qrClient.send(
      { cmd: 'set_care_completion' },
      { token: req.user.access_token, completion: body },
    );
  }

  // =====================================
  // ROUTINE STEP COMPLETIONS
  // Attendant/Groomer-only: this matches ScheduleView.jsx's actual usage
  // today (only that view renders this timeline) -- narrower than
  // care-completions' [2,3,5] since Front Desk/Manager don't need it yet.
  // =====================================

  @Get('routine-completions')
  @Roles(3) // Attendant/Groomer
  @ApiOperation({
    summary: 'Fetch routine step completions for a set of bookings',
  })
  @ApiQuery({
    name: 'booking_ids',
    required: true,
    description: 'Comma-separated booking_ids',
  })
  @ApiResponse({ status: 200, type: ListRoutineCompletionsResponseDto })
  async listRoutineCompletions(
    @Request() req: any,
    @Query('booking_ids') bookingIdsParam: string,
  ) {
    const bookingIds = (bookingIdsParam || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    // GAP FIX: tiered photo-task nudge/escalation notifications. qr-tracking
    // owns buildRoutineSteps and the notification tables but has none of
    // service_type/type_option/add_on_keys/appointment_time/booking_date/
    // assigned_staff_id itself -- no microservice-to-microservice calls, so
    // the gateway fetches it from booking-service first and passes it
    // along. A failure here must never break the actual completions fetch
    // below (ScheduleView.jsx's core polling loop) -- the notification
    // side effect is strictly best-effort.
    let bookingMeta: any[] | undefined;
    try {
      const fieldsResult: any = await firstValueFrom(
        this.bookingClient.send(
          { cmd: 'get_booking_fields_for_routine' },
          { token: req.user.access_token, bookingIds },
        ),
      );
      bookingMeta = fieldsResult?.data;
    } catch {
      bookingMeta = undefined;
    }

    return this.qrClient.send(
      { cmd: 'list_routine_completions' },
      { token: req.user.access_token, bookingIds, bookingMeta },
    );
  }

  @Post('routine-completions')
  @HttpCode(200) // state-set, not resource-creation — done:false actually deletes a row, same as care-completions
  @Roles(3) // Attendant/Groomer
  @ApiOperation({
    summary:
      'Mark one routine step done or undone (done:false removes the completion record)',
  })
  @ApiResponse({ status: 200, type: SetRoutineCompletionResponseDto })
  async setRoutineCompletion(
    @Request() req: any,
    @Body() body: RoutineCompletionDto,
  ) {
    return this.qrClient.send(
      { cmd: 'set_routine_completion' },
      { token: req.user.access_token, completion: body },
    );
  }

  // Read-only "menu" of valid step_keys for a booking -- not for the FE
  // (it already computes this locally, see ScheduleView.jsx's buildRoutine).
  // This exists for callers that can't run that JS, e.g. the AI agent
  // layer, which otherwise has no way to learn a real step_key to send to
  // POST routine-completions above. Base routine only -- see
  // qr-tracking.service.ts's getRoutineTaxonomy header comment for why
  // add-on/hourly variants can't be included (not persisted anywhere).
  @Get('routines/:booking_id')
  @Roles(3) // Attendant/Groomer
  @ApiOperation({
    summary:
      "Read-only taxonomy of valid step_keys for a booking's base routine (no add-on/hourly variants -- that data isn't persisted on any booking). For callers that can't compute step_key themselves, e.g. the AI agent layer.",
  })
  @ApiResponse({ status: 200, type: GetRoutineTaxonomyResponseDto })
  async getRoutineTaxonomy(
    @Request() req: any,
    @Param('booking_id') bookingId: string,
  ) {
    const booking: any = await firstValueFrom(
      this.bookingClient.send(
        { cmd: 'get_booking_detail' },
        { token: req.user.access_token, bookingId },
      ),
    );
    return this.qrClient.send(
      { cmd: 'get_routine_taxonomy' },
      {
        bookingId,
        serviceType: booking.data.service_type,
        appointmentTime: booking.data.appointment_time,
        petId: booking.data.pet_id,
        typeOption: booking.data.type_option,
        hourlyDuration: booking.data.hourly_duration,
        addOnKeys: booking.data.add_on_keys,
      },
    );
  }

  // =====================================
  // PET BELONGINGS (check-in)
  // =====================================

  // GAP FIX: N+1 pattern — Front Desk's Dashboard was calling the
  // single-booking endpoint below once per in-progress booking (140+
  // real requests in one real session). Bulk variant: one call,
  // comma-separated ids, same RLS/table, just .in() instead of .eq().
  @Get('belongings')
  @Roles(2, 3) // Front Desk, Attendant/Groomer
  @ApiOperation({
    summary: 'Bulk-fetch recorded belongings for multiple bookings in one call',
  })
  @ApiQuery({
    name: 'booking_ids',
    required: true,
    description: 'Comma-separated booking_ids',
    example: 'uuid-1,uuid-2,uuid-3',
  })
  @ApiResponse({ status: 200, type: GetBelongingsBulkResponseDto })
  getBelongingsBulk(
    @Request() req: any,
    @Query('booking_ids') bookingIdsParam: string,
  ) {
    const bookingIds = (bookingIdsParam || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return this.qrClient.send(
      { cmd: 'get_belongings_bulk' },
      { token: req.user.access_token, bookingIds },
    );
  }

  @Get('belongings/:booking_id')
  @Roles(2, 3) // Front Desk, Attendant/Groomer
  @ApiOperation({
    summary: "Fetch the belongings recorded for a booking's check-in, if any",
  })
  @ApiResponse({ status: 200, type: GetBelongingsResponseDto })
  async getBelongings(
    @Request() req: any,
    @Param('booking_id') bookingId: string,
  ) {
    return this.qrClient.send(
      { cmd: 'get_belongings' },
      { token: req.user.access_token, bookingId },
    );
  }

  @Put('belongings/:booking_id')
  @Roles(2) // Front Desk only
  @ApiOperation({
    summary: 'Record or update the belongings for a booking at check-in',
  })
  @ApiResponse({ status: 200, type: SaveBelongingsResponseDto })
  async saveBelongings(
    @Request() req: any,
    @Param('booking_id') bookingId: string,
    @Body() body: SaveBelongingsDto,
  ) {
    return this.qrClient.send(
      { cmd: 'save_belongings' },
      { token: req.user.access_token, bookingId, belongings: body },
    );
  }
}
