import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

// GAP FIX: no rate limiting existed before this. Protects against basic
// abuse/scripted spam today, and automatically catches a malfunctioning
// AI agent stuck in a retry loop later — same limiter, no AI-aware code.
//
// Keyed by the logged-in user when possible, falling back to IP address for
// public routes (signup/login/browsing) where there's no user yet. The
// global ThrottlerGuard runs before per-controller guards like RolesGuard,
// so `req.user` isn't set yet at this point — instead this decodes (does
// NOT verify) the JWT's `sub` claim directly from the Authorization header,
// purely to group requests into buckets. This is safe even if the token
// turns out to be invalid: RolesGuard still independently verifies it for
// real access control afterward, so a forged token here only ever results
// in its own separate rate-limit bucket, never a security bypass.
@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const userId = this.extractUserId(req);
    return userId || req.ip;
  }

  private extractUserId(req: Record<string, any>): string | null {
    const authHeader = req.headers?.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer '))
      return null;
    try {
      const payloadSegment = authHeader.slice(7).split('.')[1];
      if (!payloadSegment) return null;
      const decoded = JSON.parse(
        Buffer.from(payloadSegment, 'base64').toString('utf8'),
      );
      return decoded?.sub || null;
    } catch {
      return null;
    }
  }
}
