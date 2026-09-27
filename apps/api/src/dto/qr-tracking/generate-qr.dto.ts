import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class GenerateQrDto {
  @ApiProperty({ example: '88888888-8888-8888-8888-888888888888' })
  @IsString()
  @IsNotEmpty()
  pet_id!: string;
}
