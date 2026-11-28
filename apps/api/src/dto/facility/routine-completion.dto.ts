import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsString, IsUUID } from 'class-validator';

// Marks one routine step of a pet's grooming/boarding/daycare timeline
// done or undone. Matches toggleDone(bookingId, idx) in ScheduleView.jsx,
// except step_key replaces the raw array index — a content-derived string
// the FE computes, so a future routine-composition change can't silently
// point an old completion at the wrong step. done:false deletes the row.
export class RoutineCompletionDto {
  @ApiProperty({ example: 'a1b2c3d4-1111-4a2b-9c3d-abcdef123456' })
  @IsUUID()
  booking_id!: string;

  @ApiProperty({
    example: 'grooming-2',
    description:
      "Content-derived step key, e.g. '<category>-<occurrence within that category>'. Computed by the FE, not a raw array index.",
  })
  @IsString()
  @IsNotEmpty()
  step_key!: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  done!: boolean;
}
