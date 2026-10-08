import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseFactory, verifySupabaseUserRpc } from '@app/common';

// Replaces Capstone-Frontend's data/staffData.js (100% demo data —
// staffSchedule, staffAttendance, staffAssignments). Hosted here directly
// against Supabase, same as AuthService/AuditLogService — no microservice
// owns staff data, and this keeps authorization in one place (the RLS
// policies in db/06_staff_schedule_and_attendance.sql), not duplicated
// in application code.
//
// Same mapping as booking.service.ts's SERVICE_TYPE_NAMES and
// qr-tracking.service.ts's own copy — duplicated here for the same
// reason those two duplicate each other: no shared constants file across
// apps yet.
const SERVICE_TYPE_NAMES: Record<number, string> = {
  1: 'grooming',
  2: 'boarding',
  3: 'daycare',
  4: 'training',
  5: 'vet_consultations',
  6: 'essentials',
};

// Minutes of leeway after the scheduled shift_start before a clock-in
// counts as 'late' — business decision, confirmed this session.
const LATE_GRACE_MINUTES = 10;

@Injectable()
export class StaffService {
  async getSchedule(token: string, staffId: string) {
    const client = SupabaseFactory.createUserClient(token);
    const { data, error } = await client
      .schema('staff')
      .from('shift_schedule')
      .select('*')
      .eq('staff_id', staffId)
      .order('day_of_week', { ascending: true });
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true, data: data || [] };
  }

  async setSchedule(token: string, staffId: string, body: { day_of_week: number; shift_start?: string; shift_end?: string; is_day_off?: boolean }) {
    const client = SupabaseFactory.createUserClient(token);
    const authUser = await verifySupabaseUserRpc(client);

    const { data, error } = await client
      .schema('staff')
      .from('shift_schedule')
      .upsert(
        {
          staff_id: staffId,
          day_of_week: body.day_of_week,
          shift_start: body.is_day_off ? null : body.shift_start ?? null,
          shift_end: body.is_day_off ? null : body.shift_end ?? null,
          is_day_off: body.is_day_off ?? false,
          updated_by: authUser.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'staff_id,day_of_week' },
      )
      .select()
      .single();
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true, data };
  }

  private async resolveMarkedByNames(client: any, rows: any[]) {
    const markerIds = [...new Set(rows.map((r: any) => r.marked_by).filter(Boolean))];
    if (markerIds.length === 0) return new Map<string, string>();
    // Admin client: a Front Desk record resolving a Manager's name (or
    // vice versa) is a cross-user read, which core.users RLS silently
    // filters to zero rows for a user-scoped client — same fix applied
    // to listCareCompletions/getBelongings/booking.service.ts earlier
    // this session.
    const adminClient = SupabaseFactory.createAdminClient();
    const { data: markers, error } = await adminClient.schema('core').from('users').select('user_id, name').in('user_id', markerIds);
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return new Map((markers || []).map((m: any) => [m.user_id, m.name]));
  }

  async getAttendance(token: string, staffId: string) {
    const client = SupabaseFactory.createUserClient(token);
    const { data, error } = await client
      .schema('staff')
      .from('attendance')
      .select('*')
      .eq('staff_id', staffId)
      .order('date', { ascending: false });
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);

    const rows = data || [];
    const markerMap = await this.resolveMarkedByNames(client, rows);
    return {
      success: true,
      data: rows.map((r: any) => ({ ...r, marked_by: r.marked_by ? markerMap.get(r.marked_by) || 'Unknown' : null })),
    };
  }

  async clockIn(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    const authUser = await verifySupabaseUserRpc(client);
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    const { data: existing, error: existingError } = await client
      .schema('staff')
      .from('attendance')
      .select('attendance_id')
      .eq('staff_id', authUser.id)
      .eq('date', today)
      .maybeSingle();
    if (existingError) throw new HttpException(existingError.message, HttpStatus.INTERNAL_SERVER_ERROR);
    if (existing) throw new HttpException('Already clocked in today.', HttpStatus.CONFLICT);

    // GAP FIX: business decision this session — 'late' is computed here,
    // server-side, by comparing the real clock-in time against today's
    // scheduled shift_start plus a grace period. Not picked manually, and
    // not trusted from the client.
    const dayOfWeek = now.getDay(); // 0=Sun..6=Sat, same convention as facility.care_tasks.weekdays
    const { data: schedule } = await client
      .schema('staff')
      .from('shift_schedule')
      .select('shift_start, is_day_off')
      .eq('staff_id', authUser.id)
      .eq('day_of_week', dayOfWeek)
      .maybeSingle();

    let status = 'on_time';
    if (schedule?.shift_start && !schedule.is_day_off) {
      const [h, m] = schedule.shift_start.split(':').map(Number);
      const scheduledStart = new Date(now);
      scheduledStart.setHours(h, m, 0, 0);
      const graceDeadline = new Date(scheduledStart.getTime() + LATE_GRACE_MINUTES * 60000);
      if (now > graceDeadline) status = 'late';
    }
    // No schedule row for today (or marked day off) — clocking in anyway
    // (e.g. covering an extra shift) with nothing to compare against, so
    // it defaults to on_time rather than guessing.

    const { data, error } = await client
      .schema('staff')
      .from('attendance')
      .insert({ staff_id: authUser.id, date: today, clock_in: now.toISOString(), status })
      .select()
      .single();
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true, data };
  }

  async clockOut(token: string) {
    const client = SupabaseFactory.createUserClient(token);
    const authUser = await verifySupabaseUserRpc(client);
    const today = new Date().toISOString().slice(0, 10);

    const { data: todayRow, error: fetchError } = await client
      .schema('staff')
      .from('attendance')
      .select('attendance_id, clock_out')
      .eq('staff_id', authUser.id)
      .eq('date', today)
      .maybeSingle();
    if (fetchError) throw new HttpException(fetchError.message, HttpStatus.INTERNAL_SERVER_ERROR);
    if (!todayRow) throw new HttpException('No clock-in record for today.', HttpStatus.NOT_FOUND);
    if (todayRow.clock_out) throw new HttpException('Already clocked out today.', HttpStatus.CONFLICT);

    const { data, error } = await client
      .schema('staff')
      .from('attendance')
      .update({ clock_out: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('attendance_id', todayRow.attendance_id)
      .select()
      .single();
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true, data };
  }

  // Front Desk/Manager setting or correcting another staff member's
  // attendance row — the only path to 'absent'/'on_leave'.
  async markAttendance(token: string, staffId: string, body: { date: string; status: string; clock_in?: string; clock_out?: string }) {
    const client = SupabaseFactory.createUserClient(token);
    const authUser = await verifySupabaseUserRpc(client);

    const toTimestamp = (hhmm?: string) => {
      if (!hhmm) return null;
      const parts = hhmm.split(':').map(Number);
      const d = new Date(body.date + 'T00:00:00');
      d.setHours(parts[0] ?? 0, parts[1] ?? 0, 0, 0);
      return d.toISOString();
    };

    const { data, error } = await client
      .schema('staff')
      .from('attendance')
      .upsert(
        {
          staff_id: staffId,
          date: body.date,
          status: body.status,
          clock_in: toTimestamp(body.clock_in),
          clock_out: toTimestamp(body.clock_out),
          marked_by: authUser.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'staff_id,date' },
      )
      .select()
      .single();
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true, data };
  }

  // Designated pets/customers — derived live from booking.bookings, not a
  // new table. "Currently designated" = pending or confirmed bookings
  // assigned to this staff member.
  async getAssignments(token: string, staffId: string) {
    const client = SupabaseFactory.createUserClient(token);
    const { data: bookings, error } = await client
      .schema('booking')
      .from('bookings')
      .select('booking_id, pet_id, owner_id, service_type_id')
      .eq('assigned_staff_id', staffId)
      .in('status', ['pending', 'confirmed']);
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);

    const rows = bookings || [];
    const petIds = [...new Set(rows.map((b: any) => b.pet_id).filter(Boolean))];
    const ownerIds = [...new Set(rows.map((b: any) => b.owner_id).filter(Boolean))];

    const [{ data: pets, error: petsError }, { data: owners, error: ownersError }] = await Promise.all([
      client.schema('core').from('pets').select('pet_id, name').in('pet_id', petIds.length ? petIds : ['00000000-0000-0000-0000-000000000000']),
      client.schema('core').from('users').select('user_id, name, contact_number').in('user_id', ownerIds.length ? ownerIds : ['00000000-0000-0000-0000-000000000000']),
    ]);
    if (petsError) throw new HttpException(petsError.message, HttpStatus.INTERNAL_SERVER_ERROR);
    if (ownersError) throw new HttpException(ownersError.message, HttpStatus.INTERNAL_SERVER_ERROR);

    const petMap = new Map((pets || []).map((p: any) => [p.pet_id, p.name]));
    const ownerMap = new Map((owners || []).map((o: any) => [o.user_id, { name: o.name, contact_number: o.contact_number }]));

    return {
      success: true,
      data: rows.map((b: any) => {
        const owner = ownerMap.get(b.owner_id);
        return {
          booking_id: b.booking_id,
          pet_id: b.pet_id,
          pet_name: petMap.get(b.pet_id) || 'Unknown Pet',
          owner_name: owner?.name || 'Unknown Owner',
          owner_contact_number: owner?.contact_number || null,
          service: SERVICE_TYPE_NAMES[b.service_type_id] || String(b.service_type_id),
        };
      }),
    };
  }
}
