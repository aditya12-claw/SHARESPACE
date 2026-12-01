import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateListingSafety,
  hasBookingConflict,
  canPerformBookingAction,
  calculateReliabilityMetrics,
  calculateTrustSummary,
  calculateAccountAgeLabel,
  normalizeConditionChecklist,
  isWithinAvailabilityWindow,
} from './bookingRules';
import type { Booking } from './types';

test('validateListingSafety rejects prohibited items and allows safe items', () => {
  assert.equal(validateListingSafety('Cordless Drill Driver', 'For wood projects', 'Return clean').safe, true);
  const unsafe = validateListingSafety('Vintage Firearm Replica', 'Collectible gun', '');
  assert.equal(unsafe.safe, false);
  assert.ok(unsafe.flaggedTerm);
});

test('hasBookingConflict blocks overlapping accepted/active bookings and ignores declined/cancelled', () => {
  const existing: Pick<Booking, 'id' | 'startDate' | 'endDate' | 'status'>[] = [
    { id: 'b1', startDate: '2026-12-05', endDate: '2026-12-08', status: 'Accepted' },
    { id: 'b2', startDate: '2026-12-12', endDate: '2026-12-14', status: 'Declined' },
  ];

  assert.equal(hasBookingConflict('2026-12-07', '2026-12-10', existing), true);
  assert.equal(hasBookingConflict('2026-12-09', '2026-12-11', existing), false);
  assert.equal(hasBookingConflict('2026-12-12', '2026-12-13', existing), false);
});

test('isWithinAvailabilityWindow blocks dates outside window or on blocked dates', () => {
  assert.equal(
    isWithinAvailabilityWindow('2026-12-02', '2026-12-04', '2026-12-01', '2026-12-31', ['2026-12-10']),
    true
  );
  assert.equal(
    isWithinAvailabilityWindow('2026-12-09', '2026-12-11', '2026-12-01', '2026-12-31', ['2026-12-10']),
    false
  );
});

test('canPerformBookingAction prevents self-approval and enforces role checks', () => {
  const selfBooking = { status: 'Pending' as const, ownerId: 'u1', borrowerId: 'u1' };
  assert.equal(canPerformBookingAction(selfBooking, 'u1', 'member', 'accept').allowed, false);

  const validBooking = { status: 'Pending' as const, ownerId: 'owner', borrowerId: 'borrower' };
  assert.equal(canPerformBookingAction(validBooking, 'borrower', 'member', 'accept').allowed, false);
  assert.equal(canPerformBookingAction(validBooking, 'owner', 'member', 'accept').allowed, true);
  assert.equal(canPerformBookingAction({ ...validBooking, status: 'Disputed' }, 'owner', 'member', 'resolve_dispute').allowed, false);
  assert.equal(canPerformBookingAction({ ...validBooking, status: 'Disputed' }, 'admin1', 'admin', 'resolve_dispute').allowed, true);
});

test('calculateReliabilityMetrics builds transparent explanation without fake scores', () => {
  const metrics = calculateReliabilityMetrics({
    completedBookings: 6,
    verifiedReviewsCount: 5,
    averageRating: 4.8,
    cancellationsCount: 0,
    resolvedReportsAgainst: 0,
  });
  assert.equal(metrics.tierLabel, 'Established Member');
  assert.ok(metrics.explanation.includes('6 completed bookings'));
  assert.ok(metrics.explanation.includes('4.8/5'));
});

test('calculateTrustSummary returns null demoScore when account has zero activity and computes transparent score otherwise', () => {
  const freshNow = new Date('2026-11-30T00:00:00Z').getTime();
  const emptyTrust = calculateTrustSummary({
    createdAt: '2026-11-01T00:00:00Z',
    completedBookings: 0,
    totalBookingsCount: 0,
    verifiedReviewsCount: 0,
    averageRating: null,
    cancellationsCount: 0,
    resolvedReportsAgainst: 0,
    onTimeConfirmationsCount: 0,
    emailVerified: true,
    phoneVerified: false,
    identityVerified: false,
    isDemoProfile: true,
    nowMs: freshNow,
  });
  assert.equal(emptyTrust.demoScore, null);
  assert.equal(emptyTrust.cancellationRatePercent, null);
  assert.equal(emptyTrust.accountAgeLabel, '29 days');
  assert.equal(emptyTrust.memberSince, '2026-11-01');

  const activeTrust = calculateTrustSummary({
    createdAt: '2026-08-01T00:00:00Z',
    completedBookings: 3,
    totalBookingsCount: 4,
    verifiedReviewsCount: 2,
    averageRating: 5,
    cancellationsCount: 1,
    resolvedReportsAgainst: 0,
    onTimeConfirmationsCount: 3,
    emailVerified: true,
    phoneVerified: true,
    identityVerified: false,
    isDemoProfile: true,
    nowMs: freshNow,
  });
  // 50 + 18 + 20 + 5 + 5 - 8 = 90
  assert.equal(activeTrust.demoScore, 90);
  assert.equal(activeTrust.cancellationRatePercent, 25);
  assert.ok(activeTrust.demoScoreFormula.includes('DEMO SCORE formula'));
  assert.equal(calculateAccountAgeLabel('invalid').label, 'New Member');
});

test('normalizeConditionChecklist sanitizes untrusted values safely', () => {
  const clean = normalizeConditionChecklist({
    itemMatchesDescription: 1,
    accessoriesComplete: true,
    handoverConditionNotes: 'Lens cap intact',
  });
  assert.equal(clean.itemMatchesDescription, true);
  assert.equal(clean.accessoriesComplete, true);
  assert.equal(clean.functionalCheckPassed, false);
  assert.equal(clean.handoverConditionNotes, 'Lens cap intact');
  assert.equal(normalizeConditionChecklist(null).returnConditionMatch, false);
});

