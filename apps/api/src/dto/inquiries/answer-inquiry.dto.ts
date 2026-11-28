import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class AnswerInquiryDto {
  @ApiProperty({ example: 'Yes! Our groomers handle senior cats gently.' })
  @IsString()
  @IsNotEmpty()
  reply!: string;
}
