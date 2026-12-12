// Texture generators (T4 normal-map maths, craters, panels, stars)
import test from 'node:test';
import assert from 'node:assert/strict';
import { craterHeight, panelHeight, heightToNormal, generateStars } from '../src/texgen.js';

test('normal map of a flat surface is (128, 128, 255): the familiar light blue', () => {
  const H = new Float32Array(16 * 16);
  const n = heightToNormal(H, 16, 16, 2);
  for (let i = 0; i < 16 * 16; i++) {
    assert.ok(Math.abs(n[i * 4] - 127.5) < 1 && Math.abs(n[i * 4 + 1] - 127.5) < 1 && n[i * 4 + 2] === 255);
  }
});

test('normal map tilts against the slope: height rising with u -> normal.x < 0 (red < 128)', () => {
  const w = 16, h = 8, H = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[y * w + x] = x * 0.05; // ramp in u (no wrap in middle)
  const n = heightToNormal(H, w, h, 2);
  const i = (4 * w + 8) * 4;
  assert.ok(n[i] < 120, 'red channel below 128, got ' + n[i]);
  assert.ok(Math.abs(n[i + 1] - 127.5) < 1, 'no slope in v: green stays 128');
  assert.ok(n[i + 2] > 200 && n[i + 2] < 255);
});

test('normal map: height rising towards the TOP of the picture (v up) -> normal.y < 0', () => {
  const w = 8, h = 16, H = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[y * w + x] = (h - y) * 0.05; // higher at row 0 = top = v 1
  const n = heightToNormal(H, w, h, 2);
  const i = (8 * w + 4) * 4;
  assert.ok(n[i + 1] < 120, 'green below 128, got ' + n[i + 1]);
});

test('every normal is unit length (after decoding) and points out of the surface', () => {
  const n = heightToNormal(craterHeight(64, 64, 8, 5), 64, 64, 3);
  for (let i = 0; i < 64 * 64; i++) {
    const x = n[i * 4] / 255 * 2 - 1, y = n[i * 4 + 1] / 255 * 2 - 1, z = n[i * 4 + 2] / 255 * 2 - 1;
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 0.03);
    assert.ok(z > 0);
  }
});

test('craters: bowls below the surface, rims above it, deterministic', () => {
  const H = craterHeight(128, 128, 20, 7);
  assert.ok(Math.min(...H) < -0.3, 'has deep bowls');
  assert.ok(Math.max(...H) > 0.1, 'has raised rims');
  assert.deepEqual(craterHeight(32, 32, 5, 1), craterHeight(32, 32, 5, 1));
});

test('craters wrap around the left/right edge: the picture tiles in u (no seam at u 0/1)', () => {
  const w = 128, h = 128, H = craterHeight(w, h, 40, 9);
  let jump = 0, inner = 0;
  for (let y = 0; y < h; y++) {
    jump = Math.max(jump, Math.abs(H[y * w] - H[y * w + w - 1])); // across the seam
    inner = Math.max(inner, Math.abs(H[y * w + 60] - H[y * w + 61]));
  }
  assert.ok(jump < 1.0, 'seam step ' + jump);
  assert.ok(jump <= inner * 3 + 0.2, `seam step ${jump} is comparable to an ordinary step ${inner}`);
});

test('panels: grooves are lower than panel faces, rivets higher', () => {
  const { height, tone } = panelHeight(128, 128, 4, 4, 1);
  const cw = 32;
  assert.ok(height[10 * 128 + 0] < height[10 * 128 + 16], 'groove at a panel edge is below the face');
  assert.ok(height[16 * 128 + 16] >= 0 && height[16 * 128 + 16] <= 0.15 + 1e-9, 'panel face height in 0..0.15');
  assert.ok(height[0] > height[10 * 128 + 0], 'rivet at the corner is above the groove');
  assert.equal(tone.length, 128 * 128);
  assert.ok(cw === 32);
});

test('stars: uniform on the sphere (equal counts in equal-area latitude bands), valid u,v', () => {
  const S = generateStars(20000, 3);
  assert.ok(S.every((s) => s.u >= 0 && s.u <= 1 && s.v >= 0 && s.v <= 1));
  // equal area: sin(lat) in [-1,-.5], [-.5,0], [0,.5], [.5,1] each hold ~25 %
  const bands = [0, 0, 0, 0];
  for (const s of S) bands[Math.min(3, Math.floor((Math.sin(s.lat) + 1) / 0.5))]++;
  for (const b of bands) assert.ok(Math.abs(b / S.length - 0.25) < 0.02, JSON.stringify(bands));
  assert.ok(S.filter((s) => s.mag > 0.8).length < S.length * 0.1, 'few bright stars');
});
