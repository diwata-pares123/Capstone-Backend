import { Controller, Get, Post, Patch, Param, Body, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { StaffService } from './staff.service';
import { SetScheduleDto } from './dto/staff/set-schedule.dto';
import { MarkAttendanceDto } from './dto/staff/mark-attendance.dto';
import {
  ListScheduleResponseDto,
  SetScheduleResponseDto,
  ListAttendanceResponseDto,
  AttendanceActionResponseDto,
  ListAssignmentsResponseDto,
} from './dto/staff/staff-responses.dto';

// Replaces Capstone-Frontend's data/staffData.js (100% demo data). The
// staff directory itself (name/role/email/active) needs no new endpoint
// here — GET /auth/accounts already covers it, filtered client-side to
// role_id 2, 3, 5.
@ApiTags('Staff')
@ApiBearerAuth()
@Controller('staff')
@UseGuards(RolesGuard)
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get('schedule/:staff_id')
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: "Fetch a staff member's weekly shift schedule" })
  @ApiResponse({ status: 200, type: ListScheduleResponseDto })
  async getSchedule(@Request() req: any, @Param('staff_id') staffId: string) {
    return this.staffService.getSchedule(req.user.access_token, staffId);
  }

  @Post('schedule/:staff_id')
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: "Set one weekday's shift for a staff member (upsert)" })
  @ApiResponse({ status: 201, type: SetScheduleResponseDto })
  async setSchedule(@Request() req: any, @Param('staff_id') staffId: string, @Body() body: SetScheduleDto) {
    return this.staffService.setSchedule(req.user.access_token, staffId, body);
  }

  @Get('attendance/:staff_id')
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: "Fetch a staff member's attendance history, newest first" })
  @ApiResponse({ status: 200, type: ListAttendanceResponseDto })
  async getAttendance(@Request() req: any, @Param('staff_id') staffId: string) {
    return this.staffService.getAttendance(req.user.access_token, staffId);
  }

  @Post('attendance/clock-in')
  @Roles(2, 3, 5) // Front Desk, Attendant/Groomer, Manager — any staff, for themselves only
  @ApiOperation({ summary: "Clock in for today. Status (on_time/late) is computed server-side against the caller's own scheduled shift." })
  @ApiResponse({ status: 201, type: AttendanceActionResponseDto })
  async clockIn(@Request() req: any) {
    return this.staffService.clockIn(req.user.access_token);
  }

  @Patch('attendance/clock-out')
  @Roles(2, 3, 5) // Front Desk, Attendant/Groomer, Manager
  @ApiOperation({ summary: "Clock out for today (the caller's own open record)" })
  @ApiResponse({ status: 200, type: AttendanceActionResponseDto })
  async clockOut(@Request() req: any) {
    return this.staffService.clockOut(req.user.access_token);
  }

  @Patch('attendance/:staff_id/mark')
  @Roles(2, 5) // Front Desk, Manager — the only path to 'absent'/'on_leave'
  @ApiOperation({ summary: "Set or correct a staff member's attendance for a given date (required for absent/on_leave, which can't be inferred automatically)" })
  @ApiResponse({ status: 200, type: AttendanceActionResponseDto })
  async markAttendance(@Request() req: any, @Param('staff_id') staffId: string, @Body() body: MarkAttendanceDto) {
    return this.staffService.markAttendance(req.user.access_token, staffId, body);
  }

  @Get('assignments/:staff_id')
  @Roles(1, 5) // Business Owner, Manager
  @ApiOperation({ summary: "Fetch a staff member's currently designated pets/customers, derived from pending/confirmed bookings" })
  @ApiResponse({ status: 200, type: ListAssignmentsResponseDto })
  async getAssignments(@Request() req: any, @Param('staff_id') staffId: string) {
    return this.staffService.getAssignments(req.user.access_token, staffId);
  }
}
