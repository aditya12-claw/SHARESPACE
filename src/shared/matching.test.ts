import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMatchScore, rankResourcesForRequest, computeDemandRadar } from './matching';
import type { CommunityRequest, ResourceListing } from './types';

const sampleResource: ResourceListing = {
  id: 'res-1',
  ownerId: 'owner-1',
  title: 'Fujifilm X-T4 Mirrorless Camera Kit',
  description: 'Mirrorless camera with 35mm prime lens for campus film projects.',
  category: 'Cameras',
  images: ['/src/assets/images/hero_camera_kit_1796048182128.jpg'],
  generalLocation: 'North Campus',
  isFree: false,
  pricePerDay: 18,
  depositAmount: 50,
  minDurationDays: 1,
  maxDurationDays: 7,
  condition: 'Like New',
  rules: 'Handle lens cap carefully',
  handoverDetails: 'Campus Library atrium',
  availableFrom: '2026-12-01',
  availableTo: '2027-02-01',
  blockedDates: ['2026-12-10'],
  status: 'active',
  viewCount: 24,
  isFeatured: true,
  isDemo: true,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

const sampleRequest: CommunityRequest = {
  id: 'req-1',
  requesterId: 'user-2',
  title: 'Mirrorless Camera for Weekend Documentary',
  category: 'Cameras',
  description: 'Need a mirrorless camera with prime lens for student film project.',
  generalLocation: 'North Campus',
  neededFrom: '2026-12-05',
  neededTo: '2026-12-07',
  maxBudgetPerDay: 20,
  wantsFreeOnly: false,
  preferredCondition: 'Good',
  urgency: 'This Week',
  additionalDetails: '',
  status: 'Open',
  isDemo: true,
  createdAt: '2026-11-28T00:00:00Z',
};

test('computeMatchScore gives high score for exact category, location, budget, and dates', () => {
  const result = computeMatchScore(sampleRequest, sampleResource, ['Cameras']);
  assert.ok(result.score >= 85, `Expected high score >= 85, got ${result.score}`);
  assert.equal(result.daysRequested, 3);
  assert.equal(result.estimatedTotalCost, 54);
  assert.ok(result.reasons.some((r) => r.includes('Cameras')));
});

test('computeMatchScore detects blocked date conflict inside availability', () => {
  const blockedRequest: CommunityRequest = {
    ...sampleRequest,
    neededFrom: '2026-12-09',
    neededTo: '2026-12-11',
  };
  const result = computeMatchScore(blockedRequest, sampleResource);
  const availFactor = result.factors.find((f) => f.label === 'Availability');
  assert.equal(availFactor?.points, 0);
});

test('rankResourcesForRequest excludes own resources and paused resources', () => {
  const ownResource: ResourceListing = { ...sampleResource, id: 'res-own', ownerId: 'user-2' };
  const pausedResource: ResourceListing = { ...sampleResource, id: 'res-paused', status: 'paused' };
  const results = rankResourcesForRequest(sampleRequest, [
    ownResource,
    pausedResource,
    sampleResource,
  ]);
  assert.equal(results.length, 1);
  assert.equal(results[0].resource.id, 'res-1');
});

test('computeDemandRadar aggregates unfulfilled requests without exposing PII', () => {
  const radar = computeDemandRadar(
    [sampleRequest, { ...sampleRequest, id: 'req-2', status: 'Fulfilled' }],
    [sampleResource]
  );
  assert.equal(radar.totalOpenRequests, 1);
  assert.equal(radar.unfulfilledRequests, 1);
  assert.equal(radar.categoryTrends[0].category, 'Cameras');
  assert.equal(radar.categoryTrends[0].totalRequests, 2);
});
