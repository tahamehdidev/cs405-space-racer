// Route length and run time (G2), speed limits (G1), win sphere geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUTE_LENGTH, SPEED_MIN, SPEED_MAX, SPEED_START, PLANET_RADIUS, WIN_RADIUS, WIN_FACTOR, PLANET_POS,
  CAM_NEAR, CAM_FAR, STAR_DIR, STAR_DISTANCE, LIMIT_X, LIMIT_Y,
} from '../src/config.js';

test('speed limits: minimum is above zero and below maximum (G1)', () => {
  assert.ok(SPEED_MIN > 0);
  assert.ok(SPEED_MIN < SPEED_START && SPEED_START < SPEED_MAX);
});

test('a full run takes 60-180 s at every allowed speed (G2)', () => {
  const slowest = ROUTE_LENGTH / SPEED_MIN, fastest = ROUTE_LENGTH / SPEED_MAX, normal = ROUTE_LENGTH / SPEED_START;
  assert.ok(slowest + 4.5 <= 175, `slowest ${slowest} + 4.5 s intro must keep a margin below 180`);
  assert.ok(fastest >= 65, `fastest ${fastest} must keep a margin above 60`);
  assert.ok(normal > 60 && normal < 180, `normal ${normal}`);
});

test('win sphere is 1.5 x the planet radius and starts beyond the route end', () => {
  assert.equal(WIN_FACTOR, 1.5);
  assert.equal(WIN_RADIUS, 1.5 * PLANET_RADIUS);
  assert.ok(Math.abs(Math.abs(PLANET_POS.z) - WIN_RADIUS - ROUTE_LENGTH) < 1e-9);
});

test('the ship can always reach the win sphere (sideways limits are inside it)', () => {
  assert.ok(Math.hypot(LIMIT_X, LIMIT_Y) < WIN_RADIUS);
});

test('planet and star are inside the camera far plane; near/far ratio is sane', () => {
  assert.ok(Math.abs(PLANET_POS.z) + PLANET_RADIUS < CAM_FAR);
  assert.ok(STAR_DISTANCE < CAM_FAR);
  assert.ok(CAM_FAR / CAM_NEAR <= 100000);
});

test('star direction is a unit vector', () => {
  assert.ok(Math.abs(STAR_DIR.length() - 1) < 1e-9);
});
