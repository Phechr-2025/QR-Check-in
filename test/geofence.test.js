import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBoundaryPoints, isPointInPolygon, distanceToPolygonEdgeMeters } from '../lib/geofence.js';

const campusSquare = [
  { lat: 13.0000, lng: 100.0000 },
  { lat: 13.0000, lng: 100.0100 },
  { lat: 13.0100, lng: 100.0100 },
  { lat: 13.0100, lng: 100.0000 },
];

test('accepts a four-corner boundary', () => {
  const result = validateBoundaryPoints(campusSquare);
  assert.equal(result.ok, true);
  assert.equal(result.points.length, 4);
});

test('accepts additional boundary points', () => {
  const points = [campusSquare[0], campusSquare[1], { lat: 13.005, lng: 100.010 }, campusSquare[2], campusSquare[3]];
  assert.equal(validateBoundaryPoints(points).ok, true);
});

test('rejects fewer than three points', () => {
  assert.equal(validateBoundaryPoints(campusSquare.slice(0, 2)).ok, false);
});

test('rejects a self-crossing polygon', () => {
  const crossed = [campusSquare[0], campusSquare[2], campusSquare[1], campusSquare[3]];
  assert.equal(validateBoundaryPoints(crossed).ok, false);
});

test('recognizes a position inside the boundary', () => {
  assert.equal(isPointInPolygon(13.005, 100.005, campusSquare), true);
});

test('recognizes a position on the boundary as inside', () => {
  assert.equal(isPointInPolygon(13.005, 100.000, campusSquare), true);
});

test('rejects a position outside the boundary', () => {
  assert.equal(isPointInPolygon(13.02, 100.005, campusSquare), false);
});

test('calculates a positive nearest-edge distance for an interior point', () => {
  const distance = distanceToPolygonEdgeMeters(13.005, 100.005, campusSquare);
  assert.ok(distance > 500 && distance < 600);
});
