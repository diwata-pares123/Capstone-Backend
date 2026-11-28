import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class ReassignStaffDto {
  @ApiPropertyOptional({
    example: '88888888-8888-8888-8888-888888888888',
    nullable: true,
    description:
      'A real, active Attendant/Groomer account (role_id 3). Omit or send null to unassign.',
  })
  @IsOptional()
  @IsString()
  staff_id?: string | null;
}
