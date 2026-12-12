import * as THREE from 'three/webgpu';

// Module-level temporaries: nothing is allocated per call.
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();

const clamp = THREE.MathUtils.clamp;

//  Evaluation

// de Casteljau: three rounds of linear interpolation with the same t.
// `out` may be one of the inputs: the inputs are only read in round 1,
// and `out` is only written at the very end.
export function deCasteljau(p0, p1, p2, p3, t, out = new THREE.Vector3()) {
  _a.lerpVectors(p0, p1, t);          // round 1
  _b.lerpVectors(p1, p2, t);
  _c.lerpVectors(p2, p3, t);
  _d.lerpVectors(_a, _b, t);          // round 2
  _e.lerpVectors(_b, _c, t);
  return out.lerpVectors(_d, _e, t);  // round 3
}

// Bernstein form: w0·p0 + w1·p1 + w2·p2 + w3·p3.
// The components are computed into locals first, then written once,
// so aliasing `out` with an input is safe here too.
export function bernstein(p0, p1, p2, p3, t, out = new THREE.Vector3()) {
  const u = 1 - t;
  const w0 = u * u * u;
  const w1 = 3 * u * u * t;
  const w2 = 3 * u * t * t;
  const w3 = t * t * t;
  const x = w0 * p0.x + w1 * p1.x + w2 * p2.x + w3 * p3.x;
  const y = w0 * p0.y + w1 * p1.y + w2 * p2.y + w3 * p3.y;
  const z = w0 * p0.z + w1 * p1.z + w2 * p2.z + w3 * p3.z;
  return out.set(x, y, z);
}

// B'(t) = 3(1−t)²(P1−P0) + 6(1−t)t(P2−P1) + 3t²(P3−P2)
// Velocity per unit of t (not per second).
// t = 0 gives 3(P1−P0); t = 1 gives 3(P3−P2).
export function derivative(p0, p1, p2, p3, t, out = new THREE.Vector3()) {
  const u = 1 - t;
  const k0 = 3 * u * u;
  const k1 = 6 * u * t;
  const k2 = 3 * t * t;
  const x = k0 * (p1.x - p0.x) + k1 * (p2.x - p1.x) + k2 * (p3.x - p2.x);
  const y = k0 * (p1.y - p0.y) + k1 * (p2.y - p1.y) + k2 * (p3.y - p2.y);
  const z = k0 * (p1.z - p0.z) + k1 * (p2.z - p1.z) + k2 * (p3.z - p2.z);
  return out.set(x, y, z);
}

// Single curve

export class CubicBezier {
  constructor(p0, p1, p2, p3) {
    // clones: the caller's vectors cannot change this curve behind its back
    this.p0 = p0.clone();
    this.p1 = p1.clone();
    this.p2 = p2.clone();
    this.p3 = p3.clone();
  }

  at(t, out = new THREE.Vector3()) {
    return deCasteljau(this.p0, this.p1, this.p2, this.p3, clamp(t, 0, 1), out);
  }

  velocity(t, out = new THREE.Vector3()) {
    return derivative(this.p0, this.p1, this.p2, this.p3, clamp(t, 0, 1), out);
  }
}

// Piecewise curve

export class PiecewiseBezier {
  constructor(segments) {
    this.segments = segments;                 // array of CubicBezier
    this._loc = { segment: null, t: 0 };      // reused by locate(): no allocation per frame
  }

  // s in [0, 1] over the whole path → one segment and a local t in [0, 1].
  locate(s) {
    const n = this.segments.length;
    const x = clamp(s, 0, 1) * n;
    const index = Math.min(n - 1, Math.floor(x));   // s = 1 lands in the last segment
    this._loc.segment = this.segments[index];
    this._loc.t = x - index;
    return this._loc;
  }

  at(s, out = new THREE.Vector3()) {
    const { segment, t } = this.locate(s);
    return segment.at(t, out);
  }

  // Chain rule: d/ds = n · d/dt
  velocity(s, out = new THREE.Vector3()) {
    const { segment, t } = this.locate(s);
    return segment.velocity(t, out).multiplyScalar(this.segments.length);
  }
}

// C1 path builder

// Waypoints W0…Wn give n segments. Inner tangents: Ti = (W[i+1] − W[i−1]) / 2.
// Segment i: P0 = Wi, P3 = Wi+1, P1 = Wi + Ti/3, P2 = Wi+1 − Ti+1/3.
// Segment i ends with velocity 3(P3 − P2) = Ti+1 and segment i+1 starts with
// 3(P1 − P0) = Ti+1, so the velocities match at every joint: C¹.
export function c1Path(
  waypoints,
  startTangent = new THREE.Vector3(),
  endTangent = new THREE.Vector3()
) {
  const n = waypoints.length - 1;
  if (n < 1) throw new Error('c1Path needs at least two waypoints');

  const T = [];
  for (let i = 0; i <= n; i++) {
    if (i === 0) T.push(startTangent.clone());
    else if (i === n) T.push(endTangent.clone());
    else T.push(new THREE.Vector3().subVectors(waypoints[i + 1], waypoints[i - 1]).multiplyScalar(0.5));
  }

  const segments = [];
  for (let i = 0; i < n; i++) {
    const p0 = waypoints[i];
    const p3 = waypoints[i + 1];
    const p1 = p0.clone().addScaledVector(T[i], 1 / 3);
    const p2 = p3.clone().addScaledVector(T[i + 1], -1 / 3);
    segments.push(new CubicBezier(p0, p1, p2, p3));
  }
  return new PiecewiseBezier(segments);
}

// Re-aiming a moving camera

// v is in units per second; T is the duration of the whole curve in seconds.
// The slope at t = 0 is 3(P1 − P0) = v·T, so P1 = P0 + v·T/3 leaves at exactly
// the speed the camera already had. Likewise P2 = P3 − w·T/3 for the arrival velocity w.
export function rebuildFromVelocity(p0, v, p3, T, w = new THREE.Vector3()) {
  const a = p0.clone();                          // own copies, not the caller's vectors
  const d = p3.clone();
  const p1 = a.clone().addScaledVector(v, T / 3);
  const p2 = d.clone().addScaledVector(w, -T / 3);
  return new CubicBezier(a, p1, p2, d);
}
