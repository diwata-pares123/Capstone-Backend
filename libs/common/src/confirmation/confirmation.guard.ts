import {
  Injectable,
  CanActivate,
  ExecutionContext,
  BadRequestException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRES_CONFIRMATION_KEY } from './confirmation.decorator';

// GAP FIX: no server-side confirmation enforcement existed before this.
// A route marked @RequiresConfirmation() now rejects any request that
// doesn't include `"confirmed": true` in its body — regardless of caller,
// so a future AI agent can't be talked around it via prompting, and a
// traditional client can't skip the "are you sure" step by calling the
// API directly. Routes without the decorator are completely unaffected.
@Injectable()
export class ConfirmationGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiresConfirmation = this.reflector.getAllAndOverride<boolean>(
      REQUIRES_CONFIRMATION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiresConfirmation) return true;

    const request = context.switchToHttp().getRequest();
    if (request.body?.confirmed !== true) {
      throw new BadRequestException({
        statusCode: 400,
        message:
          'This action requires explicit confirmation. Include "confirmed": true in the request body to proceed.',
        error_code: 'CONFIRMATION_REQUIRED',
      });
    }

    return true;
  }
}
