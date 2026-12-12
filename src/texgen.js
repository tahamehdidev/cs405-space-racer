// Pure texture generators (no DOM, no Three.js), so they can be unit-tested with `npm test`.
// They produce height fields and pixel arrays; `textures.js` turns those into canvas textures.
import { rng, makeNoise3, fbm } from './proc.js';

// ---------------------------------------------------------------------------
// Height field with craters. Periodic in both directions (craters wrap around the edges),
// so the picture has no visible seam where u wraps from 1 to 0.
// Profile of one crater, d = distance / radius:
//   d < 1  : a bowl, deepest in the middle      -(1 - d^2) * depth
//   d ~ 1  : a raised rim (gaussian bump)       +rim * exp(-((d - 1) / 0.18)^2)
export function craterHeight(w, h, count = 60, seed = 1) {
  const R = rng(seed);
  const H = new Float32Array(w * h);
  const noise = makeNoise3(seed + 99);
  // base bumpiness: noise on a torus so it tiles in u
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = (x / w) * 2 * Math.PI;
      H[y * w + x] = 0.22 * (fbm(noise, Math.cos(a) * 3 + 20, Math.sin(a) * 3 + 20, (y / h) * 6, 4) - 0.5);
    }
  }
  for (let k = 0; k < count; k++) {
    const cx = R() * w, cy = R() * h;
    const r = (0.025 + 0.09 * Math.pow(R(), 2.2)) * w; // many small craters, few large
    const depth = 0.35 + 0.35 * R(), rim = 0.12 + 0.1 * R();
    const reach = Math.ceil(r * 1.6);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d > 1.6) continue;
        let add = 0;
        if (d < 1) add = -(1 - d * d) * depth;
        add += rim * Math.exp(-Math.pow((d - 1) / 0.18, 2));
        const x = (((Math.round(cx) + dx) % w) + w) % w;      // wrap around (periodic)
        const y = (((Math.round(cy) + dy) % h) + h) % h;
        H[y * w + x] += add;
      }
    }
  }
  return H;
}

// ---------------------------------------------------------------------------
// Height field of a ship hull: a grid of panels separated by grooves, each panel slightly
// raised by a random amount, with a rivet at every grid corner.
// Returns { height, tone } : tone is a per-pixel panel brightness (0..1) used for the colour map.
export function panelHeight(w, h, cols = 8, rows = 8, seed = 3) {
  const R = rng(seed);
  const panelLevel = Array.from({ length: cols * rows }, () => R());
  const height = new Float32Array(w * h);
  const tone = new Float32Array(w * h);
  const cw = w / cols, ch = h / rows;
  const groove = 3; // groove half-width in pixels
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x % cw, py = y % ch;                    // position inside the panel
      const ex = Math.min(px, cw - px), ey = Math.min(py, ch - py); // distance to the nearest panel edge
      const edge = Math.min(ex, ey);
      const lvl = panelLevel[Math.floor(y / ch) * cols + Math.floor(x / cw)];
      let hh = 0.15 * lvl;                               // each panel sits at its own small height
      if (edge < groove) hh = -0.5 * (1 - edge / groove) - 0.1; // groove, deepest at the edge
      const cornerD = Math.hypot(ex, ey);                // distance to the nearest grid corner
      if (cornerD < 5) hh += 0.45 * (1 - cornerD / 5);   // rivet bump
      height[y * w + x] = hh;
      tone[y * w + x] = lvl;
    }
  }
  return { height, tone };
}

// ---------------------------------------------------------------------------
// Height field -> tangent-space normal map, as RGBA bytes.
// For a surface z = H(u, v) the (unnormalised) normal is (-dH/du, -dH/dv, 1).
// We use central differences, wrapping at the edges (so tiles and the u seam are continuous).
// Encoding: each component -1..1 is stored as 0..255 (n * 0.5 + 0.5), so a flat surface
// (0, 0, 1) becomes the familiar light blue (128, 128, 255).
// Texture row 0 is the TOP of the picture (v = 1 after the texture flip), so "v up" = row - 1.
export function heightToNormal(H, w, h, strength = 2) {
  const out = new Uint8ClampedArray(w * h * 4);
  const at = (x, y) => H[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dHdu = (at(x + 1, y) - at(x - 1, y)) * 0.5;
      const dHdv = (at(x, y - 1) - at(x, y + 1)) * 0.5; // v increases upwards = decreasing row
      let nx = -dHdu * strength, ny = -dHdv * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * w + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * 0.5 + 0.5) * 255;
      out[i + 2] = (nz * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stars for the sky texture: random directions on the sphere, converted to (u, v) with the same
// equirectangular mapping the shader uses (sphUV). Uniform on the sphere means: y = sin(latitude)
// is uniform in [-1, 1] and longitude is uniform; just drawing uniform v would crowd stars at the poles.
export function generateStars(count, seed = 11) {
  const R = rng(seed);
  const stars = [];
  for (let i = 0; i < count; i++) {
    const y = R() * 2 - 1;                   // sin(latitude)
    const lon = (R() * 2 - 1) * Math.PI;
    const u = lon / (2 * Math.PI) + 0.5;
    const v = Math.asin(y) / Math.PI + 0.5;
    const mag = Math.pow(R(), 3);            // most stars faint, a few bright
    const tint = R();                        // 0 blue-white .. 1 warm
    stars.push({ u, v, mag, tint, lat: Math.asin(y) });
  }
  return stars;
}
