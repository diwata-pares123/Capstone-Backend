import {
  Controller,
  Get,
  Post,
  Patch,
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
import { SetScheduleDto } from './dto/staff/set-schedule.dto';
import { MarkAttendanceDto } from './dto/staff/mark-attendance.dto';
import {
  ListScheduleResponseDto,
  ListScheduleBulkResponseDto,
  SetScheduleResponseDto,
  ListAttendanceResponseDto,
  ListAttendanceBulkResponseDto,
  AttendanceActionResponseDto,
  ListAssignmentsResponseDto,
} from './dto/staff/staff-responses.dto';

// Thin proxy to the QR Tracking microservice, same pattern as
// facility.controller.ts/promotions.controller.ts — the actual logic
// lives in qr-tracking.service.ts now, not here. The staff directory
// itself (name/role/email/active) needs no new endpoint — GET
// /auth/accounts already covers it, filtered client-side to role_id
// 2, 3, 5.
@ApiTags('Staff')
@ApiBearerAuth()
@Controller('staff')
@UseGuards(RolesGuard)
export class StaffController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  // GAP FIX: same bug class as getAssignments below, found later (AI-layer
  // dev audit) -- Front Desk's own Staff Profile/roster views
  // (ManagerStaffProfilePage.jsx/ManagerStaffPage.jsx, shared components
  // also rendered by FrontdeskView.jsx) call this unconditionally with a
  // bare .catch(() => {}), so it 403'd silently and just rendered empty.
  // No stated reason existed to exclude Front Desk here specifically, and
  // getAssignments' own precedent (RLS already covers Front Desk on every
  // table these read) applies identically.
  @Get('schedule/:staff_id')
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager
  @ApiOperation({ summary: "Fetch a staff member's weekly shift schedule" })
  @ApiResponse({ status: 200, type: ListScheduleResponseDto })
  async getSchedule(@Request() req: any, @Param('staff_id') staffId: string) {
    return this.qrClient.send(
      { cmd: 'get_staff_schedule' },
      { token: req.user.access_token, staffId },
    );
  }

  // GAP FIX: N+1 pattern — Manager's Staff tab/Dashboard were calling the
  // single-staff endpoint above once per roster entry (40+ requests for
  // one screen). Bulk variant: one call, comma-separated ids, same RLS,
  // same owning microservice/table — just .in() instead of .eq() under
  // the hood. No path-segment collision with schedule/:staff_id above
  // since this route has no path segment at all.
  @Get('schedule')
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager
  @ApiOperation({
    summary:
      'Bulk-fetch weekly shift schedules for multiple staff members in one call',
  })
  @ApiQuery({
    name: 'staff_ids',
    required: true,
    description: 'Comma-separated staff user_ids',
    example: 'uuid-1,uuid-2,uuid-3',
  })
  @ApiResponse({ status: 200, type: ListScheduleBulkResponseDto })
  getScheduleBulk(
    @Request() req: any,
    @Query('staff_ids') staffIdsParam: string,
  ) {
    const staffIds = (staffIdsParam || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return this.qrClient.send(
      { cmd: 'get_staff_schedule_bulk' },
      { token: req.user.access_token, staffIds },
    );
  }

  @Post('schedule/:staff_id')
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({
    summary: "Set one weekday's shift for a staff member (upsert)",
  })
  @ApiResponse({ status: 201, type: SetScheduleResponseDto })
  async setSchedule(
    @Request() req: any,
    @Param('staff_id') staffId: string,
    @Body() body: SetScheduleDto,
  ) {
    return this.qrClient.send(
      { cmd: 'set_staff_schedule' },
      { token: req.user.access_token, staffId, schedule: body },
    );
  }

  // GAP FIX: N+1 pattern — same as schedule bulk above, one call for the
  // whole roster instead of one per staff member.
  @Get('attendance')
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager
  @ApiOperation({
    summary:
      'Bulk-fetch attendance history for multiple staff members in one call',
  })
  @ApiQuery({
    name: 'staff_ids',
    required: true,
    description: 'Comma-separated staff user_ids',
    example: 'uuid-1,uuid-2,uuid-3',
  })
  @ApiResponse({ status: 200, type: ListAttendanceBulkResponseDto })
  getAttendanceBulk(
    @Request() req: any,
    @Query('staff_ids') staffIdsParam: string,
  ) {
    const staffIds = (staffIdsParam || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return this.qrClient.send(
      { cmd: 'get_staff_attendance_bulk' },
      { token: req.user.access_token, staffIds },
    );
  }

  @Get('attendance/:staff_id')
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager
  @ApiOperation({
    summary: "Fetch a staff member's attendance history, newest first",
  })
  @ApiResponse({ status: 200, type: ListAttendanceResponseDto })
  async getAttendance(@Request() req: any, @Param('staff_id') staffId: string) {
    return this.qrClient.send(
      { cmd: 'get_staff_attendance' },
      { token: req.user.access_token, staffId },
    );
  }

  @Post('attendance/clock-in')
  @Roles(2, 3, 5) // Front Desk, Attendant/Groomer, Manager — any staff, for themselves only
  @ApiOperation({
    summary:
      "Clock in for today. Status (on_time/late) is computed server-side against the caller's own scheduled shift.",
  })
  @ApiResponse({ status: 201, type: AttendanceActionResponseDto })
  async clockIn(@Request() req: any) {
    return this.qrClient.send(
      { cmd: 'clock_in' },
      { token: req.user.access_token },
    );
  }

  @Patch('attendance/clock-out')
  @Roles(2, 3, 5) // Front Desk, Attendant/Groomer, Manager
  @ApiOperation({
    summary: "Clock out for today (the caller's own open record)",
  })
  @ApiResponse({ status: 200, type: AttendanceActionResponseDto })
  async clockOut(@Request() req: any) {
    return this.qrClient.send(
      { cmd: 'clock_out' },
      { token: req.user.access_token },
    );
  }

  @Patch('attendance/:staff_id/mark')
  @Roles(2, 5) // Front Desk, Manager — the only path to 'absent'/'on_leave'
  @ApiOperation({
    summary:
      "Set or correct a staff member's attendance for a given date (required for absent/on_leave, which can't be inferred automatically)",
  })
  @ApiResponse({ status: 200, type: AttendanceActionResponseDto })
  async markAttendance(
    @Request() req: any,
    @Param('staff_id') staffId: string,
    @Body() body: MarkAttendanceDto,
  ) {
    return this.qrClient.send(
      { cmd: 'mark_attendance' },
      { token: req.user.access_token, staffId, mark: body },
    );
  }

  // GAP FIX: Front Desk's own "Staff Profile" view (FrontdeskView.jsx)
  // renders this exact same card (ManagerStaffProfilePage, shared component)
  // and was 403'ing silently (the FE call has a bare .catch(() => {})), so
  // the table just rendered empty. RLS already covers Front Desk on every
  // table this reads (booking.bookings "BO/FD full access", core.pets "FD
  // read all pets", core.users "FD reads pet owners") — only this decorator
  // was blocking it. Also the only backend source of a pet owner's contact
  // number Front Desk has any access path to at all.
  @Get('assignments/:staff_id')
  @Roles(1, 2, 5) // Business Owner, Front Desk, Manager
  @ApiOperation({
    summary:
      "Fetch a staff member's currently designated pets/customers, derived from pending/confirmed bookings",
  })
  @ApiResponse({ status: 200, type: ListAssignmentsResponseDto })
  async getAssignments(
    @Request() req: any,
    @Param('staff_id') staffId: string,
  ) {
    return this.qrClient.send(
      { cmd: 'get_staff_assignments' },
      { token: req.user.access_token, staffId },
    );
  }
}
