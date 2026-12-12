// Engine exhaust particles (technique: particle effects). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { Exhaust } from '../src/exhaust.js';

const flame = () => { const m = new THREE.Mesh(); m.userData.length = 2; m.updateMatrixWorld(true); return m; };
const alive = (e) => Array.from(e.life).filter((x) => x > 0).length;

test('emission rate does not depend on frame rate (same puffs after 1 s at 30, 60 and 144 Hz)', () => {
  const counts = [30, 60, 144].map((hz) => {
    const e = new Exhaust(new THREE.Scene()); const f = [flame()];
    for (let i = 0; i < hz * 0.3; i++) e.update(1 / hz, f, true, 90);   // 0.3 s < puff life, so none have died yet
    return alive(e);
  });
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 2, 'counts ' + counts);
});

test('frozen game (dt = 0) emits and ages nothing; puffs die after their life', () => {
  const e = new Exhaust(new THREE.Scene()); const f = [flame()];
  e.update(0, f, true, 90); assert.equal(alive(e), 0);
  for (let i = 0; i < 30; i++) e.update(1 / 60, f, true, 90);
  const n = alive(e); assert.ok(n > 10);
  e.update(0, f, true, 90); assert.equal(alive(e), n);
  for (let i = 0; i < 90; i++) e.update(1 / 60, f, false, 90);   // stop emitting, wait > life
  assert.equal(alive(e), 0);
});

test('puffs travel with the ship: they never drift towards a camera 14 units behind within their life', () => {
  const e = new Exhaust(new THREE.Scene()); const f = [flame()];
  e.update(1 / 20, f, true, 90);
  let maxBack = 0; const z0 = e.pos[0].z;
  for (let i = 0; i < 40; i++) { e.update(1 / 60, [], false, 90); if (e.life[0] > 0) maxBack = Math.max(maxBack, e.pos[0].z - z0); }
  // relative to the ship, which moved -90 * t, a puff slips back by at most ~10 units/s * 0.55 s
  assert.ok(maxBack < 12, 'world drift ' + maxBack.toFixed(1));
});
