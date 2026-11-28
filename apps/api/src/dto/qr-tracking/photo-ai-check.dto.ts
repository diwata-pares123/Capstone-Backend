import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const MODES = ['off', 'shadow', 'on'];
const REVIEW_OUTCOMES = ['confirmed_issue', 'false_alarm'];

export class SetAiCheckSettingsDto {
  @ApiProperty({ example: 'shadow', enum: MODES })
  @IsIn(MODES)
  mode!: string;
}

// Matches Capstone-AI's own VerifyResult schema exactly (app/photo_check/schemas.py):
// confidence in [0,1], observed <=120 chars, reason <=200 chars.
export class PostPhotoCheckResultDto {
  @ApiProperty({ example: 'f037857e-0dd2-4306-842b-dce9f527c408' })
  @IsUUID()
  update_id!: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  match!: boolean;

  @ApiProperty({ example: 0.92, minimum: 0, maximum: 1 })
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence!: number;

  @ApiProperty({
    example: 'a golden retriever playing with a ball',
    maxLength: 120,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  observed!: string;

  @ApiProperty({
    example:
      'The photo clearly shows active play, matching the Playtime update type.',
    maxLength: 200,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  reason!: string;

  @ApiProperty({ example: 'groq:qwen/qwen3.8-27b' })
  @IsString()
  @MinLength(1)
  model!: string;
}

export class ReviewAiCheckDto {
  @ApiProperty({ example: 'false_alarm', enum: REVIEW_OUTCOMES })
  @IsIn(REVIEW_OUTCOMES)
  review_outcome!: string;
}
