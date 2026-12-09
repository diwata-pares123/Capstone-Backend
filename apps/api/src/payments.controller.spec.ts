import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { of, throwError } from 'rxjs';
import { PaymentsGatewayController } from './payments.controller';

// GAP FIX: gateway orchestration audit, 2026-12-09 -- write #2
// (flipReferencePaymentStatus) failing after write #1 (review_payment_proof)
// already committed used to bubble up whatever generic error the
// booking/inventory service happened to throw, with no indication the
// proof itself had already changed. Can't be forced live: both booking_id
// and order_id are validated to exist at proof-upload time and are never
// hard-deleted, and payment_status's own CHECK constraint accepts every
// value this code ever sends (confirmed via Supabase's table schema) -- so
// this failure boundary is only reachable by mocking the dependency, which
// is also how this exact kind of compensation path is tested in production
// codebases.
describe('PaymentsGatewayController — write #2 failure after the proof already flipped', () => {
  let controller: PaymentsGatewayController;
  let billingClient: { send: jest.Mock };
  let bookingClient: { send: jest.Mock };
  let inventoryClient: { send: jest.Mock };

  beforeEach(async () => {
    billingClient = { send: jest.fn() };
    bookingClient = { send: jest.fn() };
    inventoryClient = { send: jest.fn() };

    const app: TestingModule = await Test.createTestingModule({
      controllers: [PaymentsGatewayController],
      providers: [
        { provide: 'BILLING_SERVICE', useValue: billingClient },
        { provide: 'BOOKING_SERVICE', useValue: bookingClient },
        { provide: 'INVENTORY_SERVICE', useValue: inventoryClient },
      ],
    }).compile();

    controller = app.get(PaymentsGatewayController);
  });

  it('approve: surfaces a clear, actionable error (not a generic one) when the booking payment-status write fails', async () => {
    billingClient.send.mockReturnValue(
      of({ reference_type: 'booking', reference_id: 'booking-123' }),
    );
    bookingClient.send.mockReturnValue(
      throwError(() => new Error('Booking not found.')),
    );

    const req = { user: { user_id: 'reviewer-1' } };
    await expect(
      controller.approve(req, 'proof-1', { confirmed: true } as any),
    ).rejects.toThrow(
      /Payment proof proof-1 was already marked approved.*booking booking-123.*"paid".*Manual reconciliation required.*Booking not found\./s,
    );
  });

  it('reject: same clear-error contract on the inventory-order path', async () => {
    billingClient.send.mockReturnValue(
      of({ reference_type: 'order', reference_id: 'order-456' }),
    );
    inventoryClient.send.mockReturnValue(
      throwError(() => new Error('Order not found.')),
    );

    const req = { user: { user_id: 'reviewer-1' } };
    await expect(
      controller.reject(req, 'proof-2', { reason: 'blurry' } as any),
    ).rejects.toThrow(
      /Payment proof proof-2 was already marked rejected.*order order-456.*"rejected".*Manual reconciliation required.*Order not found\./s,
    );
  });

  it('approve: still returns normally end-to-end when both writes succeed', async () => {
    billingClient.send.mockReturnValue(
      of({ reference_type: 'booking', reference_id: 'booking-789' }),
    );
    bookingClient.send.mockReturnValue(of({ success: true }));

    const req = { user: { user_id: 'reviewer-1' } };
    const result = await controller.approve(
      req,
      'proof-3',
      { confirmed: true } as any,
    );
    expect(result).toEqual({
      reference_type: 'booking',
      reference_id: 'booking-789',
    });
  });
});
