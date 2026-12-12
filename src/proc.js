// Procedural helpers: a seeded random generator and 3D value noise.
// Used to paint our own textures (planet, asteroids, sky) so no outside assets are needed.
// (The 3D value-noise idea is adapted from the Week 9 race game's lib.js `noise3`.)

// mulberry32: tiny seeded PRNG. Same seed -> same sequence, so the textures never change.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 3D value noise: a random value at every integer lattice point, smoothly interpolated between.
// Evaluating it on a direction vector (a point on a sphere) has NO seam, which is why we use
// 3D noise for a texture that wraps around a planet.
export function makeNoise3(seed) {
  const R = rng(seed);
  const H = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) H[i] = R();
  const hash = (x, y, z) => H[((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 4095];
  const smooth = (t) => t * t * (3 - 2 * t); // smoothstep: no kinks at lattice points
  const lerp = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    const fx = smooth(x - X), fy = smooth(y - Y), fz = smooth(z - Z);
    // trilinear interpolation of the 8 corners of the lattice cell
    const z0 = lerp(lerp(hash(X, Y, Z), hash(X + 1, Y, Z), fx), lerp(hash(X, Y + 1, Z), hash(X + 1, Y + 1, Z), fx), fy);
    const z1 = lerp(lerp(hash(X, Y, Z + 1), hash(X + 1, Y, Z + 1), fx), lerp(hash(X, Y + 1, Z + 1), hash(X + 1, Y + 1, Z + 1), fx), fy);
    return lerp(z0, z1, fz);
  };
}

// Fractal Brownian motion: sum of noise at doubling frequency and halving amplitude. Returns 0..1.
export function fbm(noise, x, y, z, octaves = 5) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x, y, z);
    norm += amp;
    x *= 2; y *= 2; z *= 2; amp *= 0.5;
  }
  return sum / norm;
}
