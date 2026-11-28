import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
} from 'class-validator';

// Matches BelongingsModal.jsx's onSave payload exactly: { basket, items,
// note, by }. `by` is not accepted from the client — the server sets it
// from the authenticated staff member's own user_id, same as every other
// "who did this" field in this codebase (logActivity's logged_by, etc.).
export class SaveBelongingsDto {
  @ApiProperty({
    example: 'B',
    required: false,
    nullable: true,
    description: "One of 'A'-'J', or omitted/null for \"no belongings\".",
  })
  @IsOptional()
  @IsIn(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', null])
  basket?: string | null;

  @ApiProperty({ example: ['Food', 'Leash', 'Toy'], type: [String] })
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  items!: string[];

  @ApiProperty({
    example: 'Food is pre-portioned in 2 ziplocks — lunch and snack.',
    required: false,
  })
  @IsOptional()
  @IsString()
  note?: string;
}
