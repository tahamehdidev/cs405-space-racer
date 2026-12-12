// Keyboard input tests (G1: steering and speed keys). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/input.js';

const ev = (type, props) => Object.assign(new Event(type), { code: '', key: '', repeat: false, preventDefault() { this.prevented = true; }, ...props });
const setup = () => { const t = new EventTarget(); return { t, input: new Input(t) }; };

test('a held arrow key stays down until released', () => {
  const { t, input } = setup();
  t.dispatchEvent(ev('keydown', { code: 'ArrowRight' }));
  assert.equal(input.axis('ArrowLeft', 'ArrowRight'), 1);
  input.endFrame();
  assert.equal(input.axis('ArrowLeft', 'ArrowRight'), 1, 'still held on the next frame');
  t.dispatchEvent(ev('keyup', { code: 'ArrowRight' }));
  assert.equal(input.axis('ArrowLeft', 'ArrowRight'), 0);
});

test('a tap shorter than one frame still counts for that frame', () => {
  const { t, input } = setup();
  t.dispatchEvent(ev('keydown', { code: 'ArrowLeft' }));
  t.dispatchEvent(ev('keyup', { code: 'ArrowLeft' }));  // released before the frame was processed
  assert.equal(input.axis('ArrowLeft', 'ArrowRight'), -1);
  input.endFrame();
  assert.equal(input.axis('ArrowLeft', 'ArrowRight'), 0);
});

test('arrows and WASD are alternatives for steering; both together do not double the axis', () => {
  const { t, input } = setup();
  t.dispatchEvent(ev('keydown', { code: 'KeyD' }));
  assert.equal(input.axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']), 1);
  t.dispatchEvent(ev('keydown', { code: 'ArrowRight' }));
  assert.equal(input.axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']), 1);
  t.dispatchEvent(ev('keydown', { code: 'KeyA' }));
  assert.equal(input.axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']), 0, 'left + right cancel');
});

test('speed keys: E faster (+1), Q slower (-1)', () => {
  const { t, input } = setup();
  t.dispatchEvent(ev('keydown', { code: 'KeyE' }));
  assert.equal(input.axis('KeyQ', 'KeyE'), 1);
  t.dispatchEvent(ev('keyup', { code: 'KeyE' })); input.endFrame();
  t.dispatchEvent(ev('keydown', { code: 'KeyQ' }));
  assert.equal(input.axis('KeyQ', 'KeyE'), -1);
});

test('falls back to event.key when event.code is empty', () => {
  const { t, input } = setup();
  t.dispatchEvent(ev('keydown', { code: '', key: 'ArrowUp' }));
  t.dispatchEvent(ev('keydown', { code: '', key: 'a' }));
  t.dispatchEvent(ev('keydown', { code: '', key: ' ' }));
  assert.ok(input.isDown('ArrowUp') && input.isDown('KeyA') && input.isDown('Space'));
});

test('wasPressed fires once per press (not on key repeat); arrows/space are not scrolled', () => {
  const { t, input } = setup();
  const e = ev('keydown', { code: 'Space' });
  t.dispatchEvent(e);
  assert.ok(e.prevented, 'default scrolling is prevented');
  assert.ok(input.wasPressed('Space'));
  input.endFrame();
  t.dispatchEvent(ev('keydown', { code: 'Space', repeat: true }));
  assert.ok(!input.wasPressed('Space'), 'auto-repeat is not a new press');
  assert.ok(input.isDown('Space'));
});

test('losing window focus releases all keys', () => {
  const { t, input } = setup();
  t.dispatchEvent(ev('keydown', { code: 'ArrowRight' }));
  t.dispatchEvent(new Event('blur'));
  input.endFrame();
  assert.equal(input.axis('ArrowLeft', 'ArrowRight'), 0);
});
