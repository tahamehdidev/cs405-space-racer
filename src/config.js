// All tunable numbers in one place. Units: 1 world unit = 1 "km" in the HUD (cosmetic).
// The route runs along -z from the origin to the planet.
import * as THREE from 'three/webgpu';

// --- planet (spec G2) -------------------------------------------------------
export const PLANET_RADIUS = 600;
export const WIN_FACTOR = 1.5;                       // win when |ship - planet| < 1.5 * radius
export const WIN_RADIUS = PLANET_RADIUS * WIN_FACTOR;
export const ROUTE_LENGTH = 8400;                    // ship start -> edge of the win sphere
export const PLANET_POS = new THREE.Vector3(0, 0, -(ROUTE_LENGTH + WIN_RADIUS));

// --- ship speed (spec G1: min above zero, max, player changes it) ------------
// Run time = ROUTE_LENGTH / speed:  50 -> 168 s (slowest), 80 -> 105 s (start), 125 -> 67 s (fastest).
// G2 needs every run to take 60-180 s. The extremes keep a safety margin on both sides:
// the slowest run plus the 4.5 s intro is still < 180 s, the fastest is > 60 s even with the speed-up at the start.
export const SPEED_MIN = 50;
export const SPEED_MAX = 125;
export const SPEED_START = 80;
export const SPEED_ACCEL = 60;                       // units / s^2 with E / Q held

// --- steering ---------------------------------------------------------------
export const STEER_SPEED = 38;                       // max sideways speed, units / s
export const STEER_SMOOTH = 7;                       // how fast sideways speed follows the keys (1/s)
export const LIMIT_X = 75;                           // the ship stays inside this box around the route
export const LIMIT_Y = 48;
export const SHIP_RADIUS = 2.4;                      // bounding sphere for collisions

// --- light: the star (spec S3) ------------------------------------------------
// Unit vector pointing from the scene towards the star.
export const STAR_DIR = new THREE.Vector3(0.7, 0.35, 0.3).normalize();
export const STAR_DISTANCE = 28000;
export const STAR_RADIUS = 900;

// --- camera (depth precision, spec Section 4) -------------------------------------
// near 0.5 / far 40000: the planet (<= 11000 away) and the star (28000) fit in the frustum.
// 0.5 (not 1) so the cockpit camera, which sits ~1 unit from the canopy, does not clip the ship.
// Depth precision: distant things are single smooth objects (planet, star, sky has no depth), and
// nearby objects (ship, asteroids) are within ~100 units where the 24-bit depth buffer is fine.
export const CAM_NEAR = 0.5;
export const CAM_FAR = 40000;
export const CAM_FOV = 60;

// --- asteroids (spec G3) -----------------------------------------------------------
export const ASTEROID_COUNT = 230;          // spec: at least 30
export const ASTEROID_VARIANTS = 3;         // 3 different rock shapes, each drawn as one InstancedMesh
// Level of detail: icosphere subdivisions give 20 * (detail + 1)^2 triangles per rock.
// A rock closer than `dist` (to the camera) uses that level: 2420 / 720 / 180 triangles.
export const ASTEROID_LODS = [
  { detail: 10, dist: 300 },
  { detail: 5, dist: 1100 },
  { detail: 2, dist: Infinity },
];
export const CRATERS_PER_ROCK = 7;          // real bowl-shaped dents in the geometry (plus the crater normal map)
export const ASTEROID_R_MIN = 3;
export const ASTEROID_R_MAX = 12;
export const ASTEROID_START_Z = 220;        // no asteroids closer than this to the start...
export const ASTEROID_END_Z = 7800;         // ...or beyond this (the win sphere starts at 8400, the planet is at 9300)
export const ASTEROID_SPREAD_X = 90;        // sideways extent of the field around the route
export const ASTEROID_SPREAD_Y = 55;

// --- laser (spec G4) ---------------------------------------------------------------
export const LASER_COOLDOWN = 0.2;          // seconds between shots (limited fire rate)
export const BOLT_SPEED = 700;              // units / s
export const BOLT_RANGE = 1400;             // a bolt disappears after flying this far
export const BOLT_LENGTH = 9;               // visual length of the beam
export const MAX_BOLTS = 24;

// --- lives (spec G5) --------------------------------------------------------------------
export const START_LIVES = 3;
export const INVULN_TIME = 2.0;             // seconds of invulnerability after a hit
