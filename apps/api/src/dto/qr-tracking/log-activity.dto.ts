import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class LogActivityDto {
  @ApiProperty({ example: 'req-uuid-5555' })
  @IsString()
  @IsNotEmpty()
  service_request_id!: string;

  @ApiProperty({ example: 'pet-uuid-8888' })
  @IsString()
  @IsNotEmpty()
  pet_id!: string;

  @ApiProperty({ example: 'kennel-uuid-1234' })
  @IsString()
  @IsNotEmpty()
  kennel_id!: string;

  @ApiProperty({ example: 'Fed' })
  @IsString()
  @IsNotEmpty()
  activity_type!: string;

  @ApiProperty({ example: 'Ate full bowl', required: false })
  @IsOptional()
  @IsString()
  notes?: string;
}
