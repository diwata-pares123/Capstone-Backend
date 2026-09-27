import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class SubmitFeedbackDto {
  @ApiProperty({ example: 'insert-valid-completed-req-uuid' })
  @IsString()
  @IsNotEmpty()
  service_request_id!: string;

  @ApiProperty({ example: 5 })
  @IsInt()
  rating!: number;

  @ApiProperty({ example: 'Great care for my pet!', required: false })
  @IsOptional()
  @IsString()
  comments?: string;
}
