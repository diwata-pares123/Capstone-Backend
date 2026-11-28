import { ApiProperty } from '@nestjs/swagger';

// Field names match LandingPage.jsx and ManagerFeedbackPage.jsx exactly
// (fb.name, fb.stars, fb.text) — no frontend remapping needed.
export class TestimonialDto {
  @ApiProperty({
    example: 'Irene K.',
    description:
      'First name + last initial only — this is a public, unauthenticated endpoint.',
  })
  name!: string;
  @ApiProperty({ example: 5, minimum: 1, maximum: 5 }) stars!: number;
  @ApiProperty({ example: 'Bella always comes home happy!' }) text!: string;
}

export class LandingHighlightsResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty({
    example: 42,
    description:
      'Same underlying count as total_active_pets_today on /dashboard/executive.',
  })
  total_pets!: number;
  @ApiProperty({ example: 4.8 }) average_rating!: number;
  @ApiProperty({ type: [TestimonialDto] }) testimonials!: TestimonialDto[];
}
