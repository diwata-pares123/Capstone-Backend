import { ApiProperty } from '@nestjs/swagger';

export class GenerateQrDto {
  @ApiProperty({ example: '88888888-8888-8888-8888-888888888888' })
  pet_id!: string;
}
