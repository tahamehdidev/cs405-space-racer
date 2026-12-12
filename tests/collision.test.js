// Collision maths (G4, G5) and asteroid layout (G3). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spheresOverlap, segmentSphere } from '../src/collision.js';
import { generateLayout, collisionRadius } from '../src/asteroidLayout.js';
import { ASTEROID_COUNT, ASTEROID_START_Z, ASTEROID_END_Z, PLANET_POS } from '../src/config.js';

const v = (x, y, z) => ({ x, y, z });

test('spheresOverlap: |c1-c2| < r1+r2', () => {
  assert.ok(spheresOverlap(v(0, 0, 0), 2, v(3, 0, 0), 2));   // distance 3 < 4
  assert.ok(!spheresOverlap(v(0, 0, 0), 2, v(5, 0, 0), 2));  // distance 5 > 4
  assert.ok(!spheresOverlap(v(0, 0, 0), 2, v(4, 0, 0), 2));  // exactly touching is not a hit (strict <)
  assert.ok(spheresOverlap(v(1, 1, 1), 1, v(1, 1, 1), 0.1)); // same centre
});

test('segmentSphere: head-on hit returns entry point t', () => {
  const t = segmentSphere(v(0, 0, 0), v(0, 0, -100), v(0, 0, -50), 5);
  assert.ok(Math.abs(t - 0.45) < 1e-9, 'entry at z=-45 -> t=0.45, got ' + t);
});

test('segmentSphere: FAST bolt does not tunnel (end point is already beyond the asteroid)', () => {
  const p0 = v(0, 0, 0), p1 = v(0, 0, -100), c = v(0, 0, -50);
  assert.ok(!spheresOverlap(p1, 0, c, 5), 'a point test at the new position would miss');
  assert.ok(segmentSphere(p0, p1, c, 5) >= 0, 'the segment test hits');
});

test('segmentSphere: misses', () => {
  assert.equal(segmentSphere(v(0, 0, 0), v(0, 0, -100), v(20, 0, -50), 5), -1); // passes beside it
  assert.equal(segmentSphere(v(0, 0, 0), v(0, 0, -30), v(0, 0, -50), 5), -1);   // stops short
  assert.equal(segmentSphere(v(0, 0, 0), v(0, 0, 100), v(0, 0, -50), 5), -1);   // flying away
  assert.equal(segmentSphere(v(0, 0, -80), v(0, 0, -100), v(0, 0, -50), 5), -1);// already past it
});

test('segmentSphere: starting inside counts as a hit at t=0; grazing and zero-length cases', () => {
  assert.equal(segmentSphere(v(0, 0, -50), v(0, 0, -60), v(0, 0, -50), 5), 0);
  assert.ok(segmentSphere(v(4.9, 0, 0), v(4.9, 0, -100), v(0, 0, -50), 5) >= 0);   // just inside the edge
  assert.equal(segmentSphere(v(5.1, 0, 0), v(5.1, 0, -100), v(0, 0, -50), 5), -1); // just outside
  assert.equal(segmentSphere(v(9, 9, 9), v(9, 9, 9), v(0, 0, 0), 1), -1);
});

test('layout: at least 30 asteroids, as many as configured', () => {
  const L = generateLayout();
  assert.ok(L.length >= 30);
  assert.equal(L.length, ASTEROID_COUNT);
});

test('layout: no two asteroids look identical (scale, rotation, colour all differ)', () => {
  const L = generateLayout();
  const key = (a) => [a.radius, ...a.stretch, ...a.axis, a.phase, ...a.hsl].map((x) => x.toFixed(5)).join('|');
  assert.equal(new Set(L.map(key)).size, L.length);
  assert.equal(new Set(L.map((a) => a.hsl.map((x) => x.toFixed(4)).join())).size, L.length);
});

test('layout: varied sizes, several shapes, some drifting, all tumbling', () => {
  const L = generateLayout();
  const rs = L.map((a) => a.radius);
  assert.ok(Math.max(...rs) / Math.min(...rs) > 2.5);
  assert.equal(new Set(L.map((a) => a.variant)).size, 3);
  const drifting = L.filter((a) => Math.hypot(...a.vel) > 0).length;
  assert.ok(drifting >= 10 && drifting < L.length);
  assert.ok(L.every((a) => Math.abs(a.spin) > 0.1));
});

test('layout: asteroids lie between the start and the planet, not on the ship at t=0', () => {
  for (const a of generateLayout()) {
    assert.ok(-a.pos[2] > ASTEROID_START_Z - 70 && -a.pos[2] < ASTEROID_END_Z + 70);
    assert.ok(Math.abs(a.pos[2]) - collisionRadius(a) > 100, 'clear of the start position');
    assert.ok(a.pos[2] > PLANET_POS.z + 900);
  }
});

test('layout is deterministic for a seed and differs between seeds', () => {
  assert.deepEqual(generateLayout(7), generateLayout(7));
  assert.notDeepEqual(generateLayout(7), generateLayout(8));
});
