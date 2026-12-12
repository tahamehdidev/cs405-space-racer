// The target planet (spec G2, T2, S3).
//  - T2: an equirectangular texture mapped with spherical UVs computed per pixel in TSL from the
//        OBJECT-space position (positionGeometry), so the texture stays glued to the surface when the planet rotates. The u seam is handled with explicit derivatives (see `seamSafeSample`).
//  - S3: lit by the star (directional light, PBR material) -> a day/night boundary; city lights
//        glow only on the night side.
// The texture is painted by us (procedural 3D noise): no external asset.
import * as THREE from 'three/webgpu';
import {
  texture, vec2, atan, asin, abs, fract, select, dFdx, dFdy,
  positionGeometry, normalWorld, uniform, smoothstep, float,
} from 'three/tsl';
import { PLANET_RADIUS, PLANET_POS, STAR_DIR } from './config.js';
import { makeNoise3, fbm } from './proc.js';
import { toTexture } from './textures.js';

// ---------------------------------------------------------------------------
// Spherical mapping: unit direction d -> (u, v) in an equirectangular (latitude-longitude) picture.
//   u = atan2(d.z, d.x) / 2pi + 1/2   longitude  -pi..pi -> 0..1
//   v = asin(d.y) / pi + 1/2          latitude   -pi/2..pi/2 -> 0..1
export const sphUV = (d) => vec2(
  atan(d.z, d.x).div(2 * Math.PI).add(0.5),
  asin(d.y.clamp(-1, 1)).div(Math.PI).add(0.5), // clamp: rounding can push |d.y| above 1, and asin would give NaN
);

// The seam: u jumps from 1 to 0 along one meridian, so dFdx/dFdy are ~1 there and the GPU
// picks the blurriest mip level (a thin line of wrong colour). Fix: a second copy of u shifted
// by 1/2 has its jump on the opposite side of the planet; per pixel, take the derivatives from
// whichever copy changes less. We still SAMPLE at the original uv; only the mip level comes
// from the safe gradient.
export function seamSafeSample(tex, uv, fix = true) {
  const sample = texture(tex, uv);
  if (!fix) return sample; // plain version, kept only to show the bug (?seamfix=0)
  const uvShifted = vec2(fract(uv.x.add(0.5)), uv.y);
  // d is dFdx or dFdy; y is identical in both copies, so only x is compared
  const pick = (d) => select(abs(d(uv).x).lessThan(abs(d(uvShifted).x)), d(uv), d(uvShifted));
  return sample.grad(pick(dFdx), pick(dFdy));
}

// ---------------------------------------------------------------------------
// Procedural planet texture: a day colour map and a night "city lights" map, both 2:1.
// For every texel we turn (u, v) back into a direction on the sphere and sample 3D noise there,
// so the picture is seamless at the u wrap by construction.
function paintPlanet(W = 2048, H = 1024) {
  const noise = makeNoise3(405);
  const detail = makeNoise3(777);
  const dayCanvas = document.createElement('canvas');
  const nightCanvas = document.createElement('canvas');
  dayCanvas.width = nightCanvas.width = W;
  dayCanvas.height = nightCanvas.height = H;
  const dayCtx = dayCanvas.getContext('2d');
  const nightCtx = nightCanvas.getContext('2d');
  const day = dayCtx.createImageData(W, H);
  const night = nightCtx.createImageData(W, H);

  const SEA = 0.5; // elevation below this is ocean
  for (let y = 0; y < H; y++) {
    // canvas row 0 is the TOP of the picture = v 1 (the texture is flipped on upload)
    const v = 1 - (y + 0.5) / H;
    const lat = (v - 0.5) * Math.PI;
    const dy = Math.sin(lat), cl = Math.cos(lat);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const lon = (u - 0.5) * 2 * Math.PI;
      const dx = cl * Math.cos(lon), dz = cl * Math.sin(lon); // inverse of sphUV
      const h = fbm(noise, dx * 2.2 + 11, dy * 2.2 + 11, dz * 2.2 + 11, 6);
      const d2 = detail(dx * 40, dy * 40, dz * 40); // fine grain
      const ice = Math.abs(dy);
      let r, g, b;
      if (h < SEA) { // ocean: deeper = darker
        const t = (SEA - h) / SEA;
        r = 10 + 20 * (1 - t); g = 50 + 70 * (1 - t) ; b = 110 + 90 * (1 - t);
        r *= 0.8 + 0.4 * d2 * 0.3; g *= 0.9 + 0.1 * d2; b *= 0.95 + 0.1 * d2;
      } else {
        const e = (h - SEA) / (1 - SEA); // 0 coast .. 1 peaks
        if (e < 0.03) { r = 214; g = 196; b = 140; } // beach
        else if (e < 0.35) { r = 60 + 50 * e; g = 120 - 20 * e; b = 50; } // lowland green
        else if (e < 0.6) { r = 120; g = 100; b = 70; } // hills
        else { r = 150 + 80 * e; g = 140 + 80 * e; b = 130 + 80 * e; } // rock / snow
        const k = 0.85 + 0.3 * d2; r *= k; g *= k; b *= k;
      }
      if (ice > 0.86 - 0.06 * h) { r = 235; g = 242; b = 250; } // polar caps
      const i = (y * W + x) * 4;
      day.data[i] = Math.min(255, r); day.data[i + 1] = Math.min(255, g); day.data[i + 2] = Math.min(255, b); day.data[i + 3] = 255;

      // night lights: clustered warm dots on land, none on ice
      const land = h >= SEA && ice < 0.8;
      const cluster = fbm(detail, dx * 9 + 3, dy * 9 + 3, dz * 9 + 3, 3);
      const spot = detail(dx * 140, dy * 140, dz * 140);
      const lit = land && cluster > 0.55 && spot > 0.62 ? 255 * Math.min(1, (spot - 0.62) * 6) : 0;
      night.data[i] = lit; night.data[i + 1] = lit * 0.82; night.data[i + 2] = lit * 0.45; night.data[i + 3] = 255;
    }
  }
  dayCtx.putImageData(day, 0, 0);
  nightCtx.putImageData(night, 0, 0);
  return { dayCanvas, nightCanvas };
}

export class Planet {
  constructor(scene) {
    const seamFix = new URLSearchParams(location.search).get('seamfix') !== '0';
    const { dayCanvas, nightCanvas } = paintPlanet();
    this.dayTexture = toTexture(dayCanvas, { srgb: true });
    this.nightTexture = toTexture(nightCanvas, { srgb: true });

    // object-space direction from the centre to this pixel; unaffected by the mesh's rotation
    const dir = positionGeometry.normalize();
    const uv = sphUV(dir);

    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    material.colorNode = seamSafeSample(this.dayTexture, uv, seamFix);

    // Day/night: N.L with the world-space normal and the star direction.
    // nightMask = 1 where N.L < 0 (night side), 0 on the day side, smooth across the terminator.
    this.starDir = uniform(STAR_DIR.clone());
    const nDotL = normalWorld.dot(this.starDir);
    const nightMask = smoothstep(float(0.08), float(-0.18), nDotL);
    material.emissiveNode = seamSafeSample(this.nightTexture, uv, seamFix).rgb.mul(nightMask).mul(1.6);

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(PLANET_RADIUS, 128, 64), material);
    this.mesh.position.copy(PLANET_POS);
    this.mesh.rotation.z = 0.25; // axial tilt
    scene.add(this.mesh);
  }

  update(dt) {
    this.mesh.rotation.y += dt * 0.02; // slow spin; the texture rotates with it (object-space mapping)
  }
}
