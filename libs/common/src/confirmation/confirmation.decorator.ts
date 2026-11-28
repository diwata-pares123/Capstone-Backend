import { SetMetadata } from '@nestjs/common';

export const REQUIRES_CONFIRMATION_KEY = 'requiresConfirmation';

// Marks a route as requiring an explicit `{ "confirmed": true }` in the
// request body before it's allowed to execute — enforced server-side by
// ConfirmationGuard, regardless of who's calling (traditional UI or, later,
// an AI agent). See confirmation.guard.ts.
export const RequiresConfirmation = () =>
  SetMetadata(REQUIRES_CONFIRMATION_KEY, true);
