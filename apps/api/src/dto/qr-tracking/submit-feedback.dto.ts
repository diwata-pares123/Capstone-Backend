import { ApiProperty } from '@nestjs/swagger';

export class SubmitFeedbackDto {
  @ApiProperty({ example: 'insert-valid-completed-req-uuid' })
  service_request_id!: string;

  @ApiProperty({ example: 5 })
  rating!: number;

  @ApiProperty({ example: 'Great care for my pet!', required: false })
  comments?: string;
}
