import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class ConfirmActionDto {
  // Optional at the validation layer on purpose: ConfirmationGuard is what
  // enforces "must be true", with its own CONFIRMATION_REQUIRED error code.
  // Marking this required here would make ValidationPipe reject a missing
  // "confirmed" field before the guard ever runs, changing that error.
  @ApiProperty({
    example: true,
    description: 'Must be explicitly true — this action is rejected otherwise.',
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  confirmed?: boolean;
}
