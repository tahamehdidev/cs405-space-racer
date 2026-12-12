// All textures of the game, painted procedurally on 2D canvases (our own work: no downloaded assets).
//
// Colour spaces (spec T1): a texture that stores COLOUR (base colour, emissive) is sRGB, and
// Three.js converts it to linear before lighting. A texture that stores DATA (normals, roughness,
// metalness, alpha) is just numbers and must stay linear: converting it as if it were a colour
// would bend the normals and shift the roughness values.
//
// Mipmaps (spec T5): every texture here has generateMipmaps = true and trilinear filtering,
// so a far-away asteroid samples a small pre-filtered level instead of shimmering. The GPU picks
// the level from the size of the pixel's footprint in the texture: level = log2(texels per screen pixel).
import * as THREE from 'three/webgpu';
import { rng, makeNoise3, fbm } from './proc.js';
import { craterHeight, panelHeight, heightToNormal, generateStars } from './texgen.js';

const ANISOTROPY = 8;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// canvas -> texture. srgb = true for colour maps, false for data maps. Every texture gets mipmaps,
// trilinear filtering and anisotropy (spec T5); u wraps around, v is clamped.
export function toTexture(canvas, { srgb, repeatU = true, repeatV = false } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = repeatU ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = repeatV ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; // trilinear
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = ANISOTROPY;
  return t;
}

function rgbaToCanvas(w, h, rgba) {
  const c = makeCanvas(w, h);
  c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
  return c;
}

// ---------------------------------------------------------------- asteroids (T1, T4, T5, T6)
// colour map (sRGB), normal map with craters (linear), roughness map (linear).
export function asteroidTextures(size = 512) {
  const H = craterHeight(size, size, 70, 4242);
  const grain = rng(5);
  const color = new Uint8ClampedArray(size * size * 4);
  const rough = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const h = H[i];
    // light grey-brown base (the per-instance colour tints it); darker in bowls, lighter on rims
    const g = grain();
    let v = 0.72 + 0.35 * h + (g - 0.5) * 0.12;
    v = Math.min(1, Math.max(0.2, v));
    color[i * 4] = 255 * v * 1.0; color[i * 4 + 1] = 255 * v * 0.95; color[i * 4 + 2] = 255 * v * 0.88; color[i * 4 + 3] = 255;
    // roughness: dusty bowls are very rough, rims a bit smoother
    const r = Math.min(1, Math.max(0.4, 0.88 - 0.35 * Math.max(0, h) + (g - 0.5) * 0.1));
    rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = 255 * r; rough[i * 4 + 3] = 255;
  }
  return {
    map: toTexture(rgbaToCanvas(size, size, color), { srgb: true }),
    normalMap: toTexture(rgbaToCanvas(size, size, heightToNormal(H, size, size, 3.2)), { srgb: false }),
    roughnessMap: toTexture(rgbaToCanvas(size, size, rough), { srgb: false }),
  };
}

// ---------------------------------------------------------------- ship (T1, T4, T5, T6)
// opts: base [r,g,b] 0..255, stripe [r,g,b] | null, text | null, nav 'red' | 'green' | null,
//       glowBand: orange emissive band at the rear end (engines), cols, rows, seed
// Returns { map (sRGB), normalMap (linear), rmMap (linear: G = roughness, B = metalness),
//           emissiveMap (sRGB) }
export function shipTextures(opts) {
  const { base, stripe = null, text = null, nav = null, glowBand = false, cols = 8, rows = 8, seed = 3, size = 512 } = opts;
  const { height, tone } = panelHeight(size, size, cols, rows, seed);

  const cMap = makeCanvas(size, size), cx = cMap.getContext('2d');
  const cEm = makeCanvas(size, size), ex = cEm.getContext('2d');
  const colour = new Uint8ClampedArray(size * size * 4);
  const rm = new Uint8ClampedArray(size * size * 4);
  const R = rng(seed + 50);
  for (let i = 0; i < size * size; i++) {
    const t = tone[i], hh = height[i];
    const inGroove = hh < -0.05;
    const k = (0.82 + 0.3 * t) * (inGroove ? 0.45 : 1) + (R() - 0.5) * 0.04; // panel tone, dark grooves, grain
    colour[i * 4] = base[0] * k; colour[i * 4 + 1] = base[1] * k; colour[i * 4 + 2] = base[2] * k; colour[i * 4 + 3] = 255;
    rm[i * 4] = 0;
    rm[i * 4 + 1] = 255 * (inGroove ? 0.75 : 0.28 + 0.2 * t); // roughness (G): grooves are dirty and rough
    rm[i * 4 + 2] = 255 * (inGroove ? 0.35 : 0.85);           // metalness (B): clean panels are metal
    rm[i * 4 + 3] = 255;
  }
  cx.putImageData(new ImageData(colour, size, size), 0, 0);

  // decals drawn on top of the colour map
  if (stripe) {
    cx.fillStyle = `rgb(${stripe[0]},${stripe[1]},${stripe[2]})`;
    cx.fillRect(0, size * 0.44, size, size * 0.07);
    cx.fillRect(0, size * 0.54, size, size * 0.02);
  }
  if (text) {
    cx.fillStyle = 'rgba(240,240,250,0.92)';
    cx.font = `bold ${size * 0.12}px sans-serif`;
    cx.textAlign = 'center';
    cx.fillText(text, size * 0.25, size * 0.38);
    cx.fillText(text, size * 0.75, size * 0.38);
  }
  if (nav) { // navigation light on the wing tip, painted into the colour map too
    cx.fillStyle = nav === 'red' ? '#ff3030' : '#30ff60';
    cx.beginPath(); cx.arc(size * 0.88, size * 0.5, size * 0.035, 0, 7); cx.fill();
  }

  // emissive map (T6): black = no glow. Lit windows, nav lights, engine glow band.
  ex.fillStyle = '#000'; ex.fillRect(0, 0, size, size);
  if (!nav && !glowBand) { // hull: a row of lit portholes + small lights on panel corners
    for (let i = 0; i < 12; i++) {
      ex.fillStyle = i % 3 === 0 ? '#ffd890' : '#8fd8ff';
      ex.fillRect(size * (0.04 + i * 0.08), size * 0.62, size * 0.035, size * 0.02);
    }
  }
  if (nav) {
    const g = ex.createRadialGradient(size * 0.88, size * 0.5, 0, size * 0.88, size * 0.5, size * 0.07);
    g.addColorStop(0, nav === 'red' ? '#ff5050' : '#50ff80'); g.addColorStop(1, '#000');
    ex.fillStyle = g; ex.fillRect(size * 0.7, size * 0.3, size * 0.3, size * 0.4);
  }
  if (glowBand) { // v near 1 (the rear rim of an engine, top rows of the picture): hot orange
    const g = ex.createLinearGradient(0, 0, 0, size * 0.18);
    g.addColorStop(0, '#ff9030'); g.addColorStop(1, '#000');
    ex.fillStyle = g; ex.fillRect(0, 0, size, size * 0.18);
  }

  return {
    map: toTexture(cMap, { srgb: true }),
    normalMap: toTexture(rgbaToCanvas(size, size, heightToNormal(height, size, size, 2.5)), { srgb: false }),
    rmMap: toTexture(rgbaToCanvas(size, size, rm), { srgb: false }),
    emissiveMap: toTexture(cEm, { srgb: true }),
  };
}

// ---------------------------------------------------------------- sky (T3, T5)
// Equirectangular 2:1 picture: soft nebula clouds (3D noise on directions: no seam) + stars.
export function skyTexture(W = 4096, H = 2048) {
  // 1. nebula on a small canvas (cheap), later scaled up: clouds are soft anyway
  const nw = 512, nh = 256;
  const nebula = makeCanvas(nw, nh);
  const nctx = nebula.getContext('2d');
  const img = nctx.createImageData(nw, nh);
  const n1 = makeNoise3(31), n2 = makeNoise3(32);
  for (let y = 0; y < nh; y++) {
    const lat = ((1 - (y + 0.5) / nh) - 0.5) * Math.PI;
    const dy = Math.sin(lat), cl = Math.cos(lat);
    for (let x = 0; x < nw; x++) {
      const lon = ((x + 0.5) / nw - 0.5) * 2 * Math.PI;
      const dx = cl * Math.cos(lon), dz = cl * Math.sin(lon); // inverse of sphUV: no seam
      const a = fbm(n1, dx * 1.6 + 7, dy * 1.6 + 7, dz * 1.6 + 7, 5);
      const b = fbm(n2, dx * 2.4 + 3, dy * 2.4 + 3, dz * 2.4 + 3, 5);
      const cloud = Math.max(0, a - 0.46) * 3.2;     // where the gas is
      const band = Math.exp(-dy * dy * 6);           // brighter near the equator: a galactic band
      const m = Math.min(1, cloud * (0.35 + 0.9 * band));
      const i = (y * nw + x) * 4;
      img.data[i] = 6 + 120 * m * (0.5 + b);         // purple-blue with warm patches
      img.data[i + 1] = 8 + 50 * m * b;
      img.data[i + 2] = 18 + 150 * m * (1.1 - 0.4 * b);
      img.data[i + 3] = 255;
    }
  }
  nctx.putImageData(img, 0, 0);

  const sky = makeCanvas(W, H);
  const g = sky.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.drawImage(nebula, 0, 0, W, H);

  // 2. stars at full resolution. An equirectangular picture is stretched horizontally by
  //    1 / cos(latitude); a round star must therefore be drawn squeezed by cos(latitude)
  //    in x, so that it looks round on the sphere.
  const stars = generateStars(9000, 11);
  for (const s of stars) {
    const x = s.u * W, y = (1 - s.v) * H;
    const stretch = 1 / Math.max(0.15, Math.cos(s.lat));
    const r = 0.55 + 1.0 * s.mag; // radius in sky pixels (kept small: the sky is magnified on screen)
    const c = s.tint < 0.5 ? [200 + 55 * s.tint, 215 + 40 * s.tint, 255] : [255, 235 - 60 * (s.tint - 0.5), 200 - 80 * (s.tint - 0.5)];
    const a = 0.35 + 0.65 * s.mag;
    g.fillStyle = `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
    g.beginPath(); g.ellipse(x, y, r * stretch, r, 0, 0, Math.PI * 2); g.fill();
    if (s.mag > 0.6) { // a faint halo on the brightest ones
      g.fillStyle = `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},0.12)`;
      g.beginPath(); g.ellipse(x, y, r * 2.2 * stretch, r * 2.2, 0, 0, Math.PI * 2); g.fill();
    }
  }
  return toTexture(sky, { srgb: true });
}

// ---------------------------------------------------------------- alpha textures (T6)
// Soft round glow: white with a radial alpha falloff (explosion flash sprite).
export function glowTexture(size = 128) {
  const c = makeCanvas(size, size), g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,230,160,0.75)');
  grad.addColorStop(0.6, 'rgba(255,140,40,0.25)');
  grad.addColorStop(1, 'rgba(255,100,20,0)');
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  return toTexture(c, { srgb: true, repeatU: false });
}

// Alpha map for the laser glow: opaque in the middle, fading to nothing at both ends.
// It is DATA (alphaMap reads the green channel), so it stays linear. On a cylinder v runs along the beam.
export function beamAlphaTexture() {
  const w = 4, h = 64, c = makeCanvas(w, h), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#000'); grad.addColorStop(0.2, '#fff'); grad.addColorStop(0.8, '#fff'); grad.addColorStop(1, '#000');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  return toTexture(c, { srgb: false, repeatU: false });
}
