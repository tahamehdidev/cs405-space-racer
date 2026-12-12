// Bezier maths tests (spec S2). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { deCasteljau, bernstein, derivative, CubicBezier, PiecewiseBezier, c1Path, rebuildFromVelocity } from '../src/bezier.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const near = (a, b, eps = 1e-9) => a.distanceTo(b) < eps;
const P = [V(0, 0, 0), V(10, 20, -5), V(30, -10, 8), V(40, 5, 2)];

test('curve starts at P0 and ends at P3', () => {
  assert.ok(near(deCasteljau(...P, 0), P[0]));
  assert.ok(near(deCasteljau(...P, 1), P[3]));
});

test('de Casteljau and Bernstein agree for many t', () => {
  for (let i = 0; i <= 50; i++) {
    const t = i / 50;
    assert.ok(near(deCasteljau(...P, t), bernstein(...P, t), 1e-9), 't=' + t);
  }
});

test('midpoint of a cubic is (P0 + 3P1 + 3P2 + P3) / 8', () => {
  const m = P[0].clone().add(P[1].clone().multiplyScalar(3)).add(P[2].clone().multiplyScalar(3)).add(P[3]).multiplyScalar(1 / 8);
  assert.ok(near(deCasteljau(...P, 0.5), m));
});

test('end tangents: B\'(0) = 3(P1-P0) and B\'(1) = 3(P3-P2)', () => {
  assert.ok(near(derivative(...P, 0), P[1].clone().sub(P[0]).multiplyScalar(3)));
  assert.ok(near(derivative(...P, 1), P[3].clone().sub(P[2]).multiplyScalar(3)));
});

test('analytic derivative matches a finite difference', () => {
  for (const t of [0.1, 0.37, 0.5, 0.8]) {
    const h = 1e-5;
    const fd = deCasteljau(...P, t + h).sub(deCasteljau(...P, t - h)).multiplyScalar(1 / (2 * h));
    assert.ok(near(derivative(...P, t), fd, 1e-4), 't=' + t);
  }
});

test('a curve with collinear, equally spaced control points moves at constant speed along the line', () => {
  const L = [V(0, 0, 0), V(1, 0, 0), V(2, 0, 0), V(3, 0, 0)];
  for (const t of [0, 0.25, 0.5, 1]) assert.ok(Math.abs(deCasteljau(...L, t).x - 3 * t) < 1e-12);
});

test('c1Path: positions meet at every joint (C0) and velocities are equal (C1)', () => {
  const W = [V(0, 0, 0), V(30, 10, -20), V(10, 25, -50), V(-20, 5, -40), V(0, 0, -80)];
  const path = c1Path(W);
  const segs = path.segments;
  assert.equal(segs.length, 4);
  for (let i = 0; i < segs.length - 1; i++) {
    assert.ok(near(segs[i].at(1), segs[i + 1].at(0)), 'C0 at joint ' + i);
    assert.ok(near(segs[i].velocity(1), segs[i + 1].velocity(0)), 'C1 at joint ' + i);
  }
  // and through the whole path, velocity (per s) is continuous across each joint
  for (let i = 1; i < 4; i++) {
    const s = i / 4, e = 1e-9;
    assert.ok(near(path.velocity(s - e), path.velocity(s + e), 1e-4));
  }
  assert.ok(near(path.at(0), W[0]) && near(path.at(1), W[4]));
  for (let i = 0; i < W.length; i++) assert.ok(near(path.at(i / 4), W[i], 1e-9), 'passes through waypoint ' + i);
});

test('c1Path: start and end at rest when end tangents are zero', () => {
  const path = c1Path([V(0, 0, 0), V(5, 5, 5), V(10, 0, 0)]);
  assert.ok(path.velocity(0).length() < 1e-9);
  assert.ok(path.velocity(1).length() < 1e-9);
});

test('a path with a deliberately broken joint is NOT C1 (the test can fail)', () => {
  const a = new CubicBezier(V(0, 0, 0), V(1, 0, 0), V(2, 0, 0), V(3, 0, 0));
  const b = new CubicBezier(V(3, 0, 0), V(3, 5, 0), V(3, 8, 0), V(3, 10, 0)); // turns 90 degrees
  assert.ok(!near(a.velocity(1), b.velocity(0), 1e-3));
});

test('rebuildFromVelocity: new curve leaves with exactly the camera\'s current velocity', () => {
  const p0 = V(5, 6, 7), v = V(12, -3, 40), p3 = V(50, 0, -20), T = 1.4;
  const c = rebuildFromVelocity(p0, v, p3, T);
  // velocity per second = B'(0) / T
  assert.ok(near(c.velocity(0).multiplyScalar(1 / T), v, 1e-9));
  assert.ok(near(c.p1, p0.clone().addScaledVector(v, T / 3)));
  assert.ok(near(c.at(0), p0) && near(c.at(1), p3));
  assert.ok(c.velocity(1).length() < 1e-9, 'default end velocity is zero');
});

test('rebuild keeps velocity continuous: sampled at 60 Hz there is no velocity jump at the switch', () => {
  // camera moving along an old curve, rebuilt at t=0.4 towards a new target
  const T = 1.0, old = new CubicBezier(V(0, 0, 0), V(20, 0, 0), V(40, 20, 0), V(60, 20, 0));
  const t0 = 0.4, pos = old.at(t0), vel = old.velocity(t0).multiplyScalar(1 / T); // per second
  const fresh = rebuildFromVelocity(pos, vel, V(100, 30, 10), T);
  const vBefore = old.velocity(t0).multiplyScalar(1 / T);
  const vAfter = fresh.velocity(0).multiplyScalar(1 / T);
  assert.ok(near(vBefore, vAfter, 1e-9));
  // naive rebuild WITHOUT the velocity term (P1 = P0) would jerk:
  const naive = rebuildFromVelocity(pos, V(0, 0, 0), V(100, 30, 10), T);
  assert.ok(naive.velocity(0).length() < 1e-9 && vBefore.length() > 10, 'naive starts from rest: a visible jerk');
});

test('advancing t by dt / duration finishes after the duration at 60 Hz and 144 Hz alike', () => {
  const finish = (hz, T) => { let t = 0, frames = 0; while (t < 1) { t += (1 / hz) / T; frames++; } return frames / hz; };
  for (const T of [1.2, 4.5]) {
    assert.ok(Math.abs(finish(60, T) - T) < 1 / 60 + 1e-9);
    assert.ok(Math.abs(finish(144, T) - T) < 1 / 144 + 1e-9);
  }
});
