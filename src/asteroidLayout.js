// Where every asteroid is and what it looks like. Pure data (no Three.js), so it can be tested.
// Asteroids come in small clusters along the route; every one gets its own random scale, spin
// and colour, so no two are identical (spec G3).
import { rng } from './proc.js';
import {
  ASTEROID_COUNT, ASTEROID_VARIANTS, ASTEROID_R_MIN, ASTEROID_R_MAX,
  ASTEROID_START_Z, ASTEROID_END_Z, ASTEROID_SPREAD_X, ASTEROID_SPREAD_Y,
} from './config.js';

export function generateLayout(seed = 2026, count = ASTEROID_COUNT) {
  const R = rng(seed);
  const between = (a, b) => a + (b - a) * R();
  const list = [];
  while (list.length < count) {
    // a cluster centre somewhere along the route, 2-5 rocks around it
    const cz = -between(ASTEROID_START_Z, ASTEROID_END_Z);
    // triangular distribution (sum of two uniforms): clusters concentrate around the route,
    // so a ship that never steers keeps meeting rocks, while the edges are quieter
    const cx = (R() + R() - 1) * ASTEROID_SPREAD_X;
    const cy = (R() + R() - 1) * ASTEROID_SPREAD_Y;
    const n = 2 + Math.floor(R() * 4);
    for (let k = 0; k < n && list.length < count; k++) {
      const r = ASTEROID_R_MIN + (ASTEROID_R_MAX - ASTEROID_R_MIN) * Math.pow(R(), 1.6); // mostly small, some big
      const drifting = R() < 0.45; // some drift sideways
      const ang = between(0, Math.PI * 2);
      const speed = drifting ? between(3, 14) : 0;
      list.push({
        variant: Math.floor(R() * ASTEROID_VARIANTS),
        pos: [cx + between(-35, 35), cy + between(-25, 25), cz + between(-60, 60)],
        vel: [Math.cos(ang) * speed, Math.sin(ang) * speed * 0.6, 0],
        radius: r,                                           // base radius (sphere used for collisions)
        stretch: [between(0.75, 1.25), between(0.75, 1.25), between(0.75, 1.25)], // non-uniform scale
        axis: normalize([between(-1, 1), between(-1, 1), between(-1, 1)]),
        spin: between(0.3, 1.6) * (R() < 0.5 ? -1 : 1),     // rad / s: tumbling
        phase: between(0, Math.PI * 2),                      // starting rotation
        hsl: [between(0.04, 0.12), between(0.08, 0.35), between(0.35, 0.7)],
      });
    }
  }
  return list;
}

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

// Collision radius of one asteroid: base radius times its largest stretch.
export const collisionRadius = (a) => a.radius * Math.max(...a.stretch);
