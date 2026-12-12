// Adaptive resolution logic (frame-rate stability). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveScale } from '../src/quality.js';

const run = (q, fps, seconds) => {
  const changes = [];
  for (let t = 0; t < seconds; t += 1 / fps) { const s = q.update(1 / fps); if (s !== null) changes.push(+s.toFixed(2)); }
  return changes;
};

test('a slow GPU lowers the resolution step by step, never below the minimum', () => {
  const q = new AdaptiveScale({ max: 1.5 });
  const changes = run(q, 30, 20);
  assert.ok(changes.length >= 3 && changes[0] < 1.5, 'it lowered: ' + changes);
  assert.equal(q.scale, 0.6);
});

test('a fast GPU keeps the full resolution and never changes it', () => {
  const q = new AdaptiveScale({ max: 1.5 });
  assert.deepEqual(run(q, 120, 20), []);
  assert.equal(q.scale, 1.5);
});

test('between the thresholds nothing changes (no flip-flopping)', () => {
  const q = new AdaptiveScale({ max: 1.5 });
  assert.deepEqual(run(q, 52, 30), []);
});

test('after the load drops, the resolution rises again, but only after several good seconds', () => {
  const q = new AdaptiveScale({ max: 1.5 });
  run(q, 30, 6);
  const low = q.scale;
  assert.ok(low < 1.5);
  run(q, 120, 3);
  assert.ok(q.scale <= low, 'not raised after only 3 good seconds');
  run(q, 120, 60);
  assert.equal(q.scale, 1.5);
});

test('a hidden-tab frame (dt > 0.5 s) is not counted as a slow frame', () => {
  const q = new AdaptiveScale({ max: 1.5 });
  run(q, 120, 3);
  assert.equal(q.update(5), null);
  assert.equal(q.scale, 1.5);
});
