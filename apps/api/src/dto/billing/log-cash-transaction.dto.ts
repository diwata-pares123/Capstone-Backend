import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class LogCashTransactionDto {
  @ApiProperty({ example: '2026-10-24' })
  @IsISO8601()
  @IsNotEmpty()
  date!: string;

  @ApiProperty({
    example: 'Booking balance',
    enum: ['Booking balance', 'Shop sale', 'Walk-in service', 'Other'],
  })
  @IsIn(['Booking balance', 'Shop sale', 'Walk-in service', 'Other'])
  type!: string;

  @ApiPropertyOptional({ example: 'BK-0012' })
  @IsOptional()
  @IsString()
  reference?: string;

  @ApiPropertyOptional({ example: 'Irene Kim' })
  @IsOptional()
  @IsString()
  customer?: string;

  @ApiProperty({ example: 850 })
  @IsNumber()
  @Min(0.01)
  amount!: number;
}
