import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CashTransactionRecordDto {
  @ApiProperty() transaction_id!: string;
  @ApiProperty() transaction_date!: string;
  @ApiProperty() type!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) reference?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) customer?:
    | string
    | null;
  @ApiProperty() amount!: number;
  @ApiProperty() recorded_by!: string;
  @ApiProperty() created_at!: string;
}

export class CashTallyRecordDto {
  @ApiProperty() tally_id!: string;
  @ApiProperty() tally_date!: string;
  @ApiProperty() opening_float!: number;
  @ApiProperty({
    description:
      "Computed server-side: opening_float + that date's logged transactions. Never stored.",
  })
  expected_cash!: number;
  @ApiProperty() counted_cash!: number;
  @ApiProperty({ description: 'counted_cash - expected_cash' })
  variance!: number;
  @ApiProperty() counted_by!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) notes?: string | null;
  @ApiProperty() reviewed!: boolean;
  @ApiPropertyOptional({ type: String, nullable: true }) reviewed_by?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reviewed_at?:
    | string
    | null;
  @ApiProperty() created_at!: string;
}

export class LogCashTransactionResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: CashTransactionRecordDto })
  data!: CashTransactionRecordDto;
}

export class ListCashTransactionsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [CashTransactionRecordDto] })
  data!: CashTransactionRecordDto[];
}

export class SubmitCashTallyResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: CashTallyRecordDto }) data!: CashTallyRecordDto;
}

export class ListCashTalliesResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({ type: [CashTallyRecordDto] }) data!: CashTallyRecordDto[];
}
