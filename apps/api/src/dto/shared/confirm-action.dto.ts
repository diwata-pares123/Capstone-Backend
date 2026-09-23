import { ApiProperty } from '@nestjs/swagger';

export class ConfirmActionDto {
  @ApiProperty({ example: true, description: 'Must be explicitly true — this action is rejected otherwise.' })
  confirmed!: boolean;
}
