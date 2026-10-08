import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsString, IsUUID } from 'class-validator';

// Marks one calendar occurrence of a task done or undone. Matches
// setCareDone(taskId, iso, done, by) in facilityCareStore.js — done:false
// deletes the completion record rather than storing a "false" state.
export class CareCompletionDto {
  @ApiProperty({ example: '7b1e2c3a-1111-4a2b-9c3d-abcdef123456' })
  @IsUUID()
  task_id!: string;

  @ApiProperty({ example: '2026-10-08', description: 'YYYY-MM-DD' })
  @IsString()
  @IsNotEmpty()
  date!: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  done!: boolean;
}
