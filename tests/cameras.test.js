// Camera rig tests (spec S2, S4): intro, chase, view switch, God mode. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { CameraRig, CAM, PositionHistory } from '../src/cameras.js';
import { PLANET_POS } from '../src/config.js';

function makeRig() {
  const root = new THREE.Group(), hull = new THREE.Group();
  root.add(hull);
  const ship = { root, hull, position: root.position, speed: 90 };
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 40000);
  const rig = new CameraRig(camera, ship);
  return { ship, rig, camera };
}
// advance the game by dt: the ship flies straight at its speed, then the camera updates
const step = (ship, rig, dt) => { ship.position.z -= ship.speed * dt; rig.updateGame(dt); };
const rel = (ship, camera) => camera.position.clone().sub(ship.position); // camera offset from the ship

test('history: interpolates between samples and clamps outside', () => {
  const h = new PositionHistory();
  h.push(0, new THREE.Vector3(0, 0, 0)); h.push(1, new THREE.Vector3(10, 0, 0));
  assert.ok(Math.abs(h.at(0.25).x - 2.5) < 1e-9);
  assert.equal(h.at(-5).x, 0); assert.equal(h.at(9).x, 10);
});

test('intro: starts behind the ship with the planet in view (G2), ends in the chase pose', () => {
  const { ship, rig, camera } = makeRig();
  rig.updateGame(0);
  const start = rel(ship, camera);
  assert.ok(start.z > 50 && start.length() > 80, 'starts well behind the ship (positive z = behind)');
  const planet = PLANET_POS.clone().project(camera);
  assert.ok(Math.abs(planet.x) < 0.5 && Math.abs(planet.y) < 0.5 && planet.z < 1, 'planet is on screen at the first frame: ' + planet.toArray().map((x) => x.toFixed(2)));
  const shipNdc = ship.position.clone().project(camera);
  assert.ok(Math.abs(shipNdc.x) < 0.9 && Math.abs(shipNdc.y) < 0.9, 'ship on screen too');
  for (let t = 0; t < CAM.introDuration + 0.1; t += 1 / 60) step(ship, rig, 1 / 60);
  assert.equal(rig.mode, 'view');
  const end = rel(ship, camera);
  assert.ok(end.z > 3 && end.y > 1, 'ends behind and above the ship, got ' + end.toArray().map((x) => x.toFixed(1)));
  assert.ok(end.distanceTo(rig.liveOffset) < 1e-6, 'exactly at the live chase pose: no jump at the hand-off');
});

test('intro: smooth at 60 Hz and 144 Hz (no frame-to-frame jump in the ship-relative position, no velocity spike)', () => {
  for (const hz of [60, 144]) {
    const { ship, rig, camera } = makeRig();
    rig.updateGame(0);
    let prev = rel(ship, camera), prevV = null, maxStep = 0, maxDV = 0;
    const dt = 1 / hz;
    for (let t = 0; t < CAM.introDuration + 1; t += dt) {
      step(ship, rig, dt);
      const cur = rel(ship, camera);
      const v = cur.clone().sub(prev).multiplyScalar(1 / dt);
      maxStep = Math.max(maxStep, cur.distanceTo(prev));
      if (prevV) maxDV = Math.max(maxDV, v.distanceTo(prevV));
      prev = cur; prevV = v;
    }
    assert.ok(maxStep < 1.6, `hz ${hz}: biggest per-frame move ${maxStep.toFixed(3)} (a 70-unit fly-by in 4.5 s is ~1.2 per 60 Hz frame at most)`);
    // velocity changes gradually: its biggest frame-to-frame change is a small fraction of the peak speed
    assert.ok(maxDV < 8, `hz ${hz}: velocity jump ${maxDV.toFixed(2)} u/s`);
  }
});

test('intro takes the same time at 60 Hz and 144 Hz', () => {
  const dur = (hz) => { const { ship, rig } = makeRig(); let t = 0; while (rig.mode === 'intro' && t < 20) { step(ship, rig, 1 / hz); t += 1 / hz; } return t; };
  assert.ok(Math.abs(dur(60) - CAM.introDuration) < 0.03 && Math.abs(dur(144) - CAM.introDuration) < 0.03);
});

test('chase camera trails the ship: sits behind and above, further back when faster', () => {
  const offsetAt = (speed) => {
    const { ship, rig, camera } = makeRig(); ship.speed = speed; rig.reset(); rig.skipIntro();
    for (let t = 0; t < 6; t += 1 / 60) step(ship, rig, 1 / 60);
    return rel(ship, camera);
  };
  const slow = offsetAt(55), fast = offsetAt(150);
  assert.ok(slow.z > 5 && slow.y > 2);
  assert.ok(fast.z > slow.z + 4, `faster -> further behind (${slow.z.toFixed(1)} vs ${fast.z.toFixed(1)})`);
  assert.ok(Math.abs(slow.x) < 0.05, 'no sideways offset when flying straight');
});

test('chase camera lags sideways while steering and recentres afterwards', () => {
  const { ship, rig, camera } = makeRig(); rig.skipIntro();
  for (let t = 0; t < 6; t += 1 / 60) step(ship, rig, 1 / 60);
  for (let t = 0; t < 0.6; t += 1 / 60) { ship.position.x += 38 / 60; step(ship, rig, 1 / 60); }
  assert.ok(rel(ship, camera).x < -1, 'camera is left of the ship (it lags) after the ship moved right: ' + rel(ship, camera).x.toFixed(2));
  for (let t = 0; t < 3; t += 1 / 60) step(ship, rig, 1 / 60);
  assert.ok(Math.abs(rel(ship, camera).x) < 0.05, 'recentred');
});

test('look-at target is ahead of the ship, so the ship is in the frame', () => {
  const { ship, rig, camera } = makeRig(); rig.skipIntro();
  for (let t = 0; t < 6; t += 1 / 60) step(ship, rig, 1 / 60);
  const p = ship.position.clone().project(camera);
  assert.ok(Math.abs(p.x) < 0.2 && Math.abs(p.y) < 0.9 && p.z < 1, 'ship near the screen centre: ' + p.toArray().map((x) => x.toFixed(2)));
});

test('view switch (C): transition ends exactly at the cockpit, which rides with the hull', () => {
  const { ship, rig, camera } = makeRig(); rig.skipIntro();
  for (let t = 0; t < 6; t += 1 / 60) step(ship, rig, 1 / 60);
  rig.toggleView();
  assert.equal(rig.mode, 'transition');
  let t = 0; while (rig.mode === 'transition' && t < 5) { step(ship, rig, 1 / 60); t += 1 / 60; }
  assert.ok(Math.abs(t - CAM.viewDuration) < 0.03, 'took ' + t.toFixed(3) + ' s');
  const want = ship.hull.localToWorld(CAM.cockpitPos.clone());
  assert.ok(camera.position.distanceTo(want) < 1e-6, 'camera is at the cockpit position');
  // the end point moves with the ship: the cockpit offset stays constant while the ship keeps flying
  const a = rel(ship, camera); for (let i = 0; i < 120; i++) step(ship, rig, 1 / 60);
  assert.ok(a.distanceTo(rel(ship, camera)) < 1e-6);
});

test('view switch: the camera never jumps between frames (also when it is toggled back mid-flight)', () => {
  const { ship, rig, camera } = makeRig(); rig.skipIntro();
  for (let t = 0; t < 6; t += 1 / 60) step(ship, rig, 1 / 60);
  let prev = rel(ship, camera), prevV = null, maxStep = 0, maxDV = 0, switched = 0;
  const dt = 1 / 60;
  rig.toggleView();
  for (let i = 0; i < 240; i++) {
    if (i === 30 && switched === 0) { rig.toggleView(); switched++; }   // reverse in the MIDDLE of the move (rebuild with P1 = P0 + v T / 3)
    step(ship, rig, dt);
    const cur = rel(ship, camera), v = cur.clone().sub(prev).multiplyScalar(1 / dt);
    maxStep = Math.max(maxStep, cur.distanceTo(prev));
    if (prevV) maxDV = Math.max(maxDV, v.distanceTo(prevV));
    prev = cur; prevV = v;
  }
  assert.equal(switched, 1);
  assert.ok(maxStep < 0.9, 'max per-frame move ' + maxStep.toFixed(3));
  assert.ok(maxDV < 6, 'no velocity spike at the rebuild: ' + maxDV.toFixed(2) + ' u/s');
});

test('a rebuild WITHOUT the velocity term would jerk (so the test above is meaningful)', () => {
  const { ship, rig, camera } = makeRig(); rig.skipIntro();
  for (let t = 0; t < 6; t += 1 / 60) step(ship, rig, 1 / 60);
  rig.toggleView();
  for (let i = 0; i < 30; i++) step(ship, rig, 1 / 60);
  const v = rig.offsetVel.clone();
  assert.ok(v.length() > 3, 'camera is moving at speed ' + v.length().toFixed(1));
  rig.offsetVel.set(0, 0, 0); // pretend we forgot the velocity
  rig.toggleView();
  const before = rel(ship, camera); step(ship, rig, 1 / 60);
  const naive = rel(ship, camera).sub(before).multiplyScalar(60);
  assert.ok(naive.distanceTo(v) > 3, 'velocity would suddenly change by ' + naive.distanceTo(v).toFixed(1));
});

test('God mode: free camera moves with W/S/A/D/Q/E and Shift is faster; mouse look turns', () => {
  const { ship, rig, camera } = makeRig(); rig.skipIntro(); step(ship, rig, 1 / 60);
  rig.enterGod();
  const keys = (held) => ({ any: (c) => (Array.isArray(c) ? c : [c]).some((k) => held.has(k)), axis(n, p) { return (this.any(p) ? 1 : 0) - (this.any(n) ? 1 : 0); }, mouse: { down: false, dx: 0, dy: 0 } });
  const fwd0 = rig.freeForward();
  let held = new Set(['KeyW']); const p0 = camera.position.clone();
  for (let i = 0; i < 60; i++) rig.updateFree(1 / 60, keys(held));
  const moved = camera.position.clone().sub(p0);
  assert.ok(moved.length() > 40 && moved.normalize().dot(fwd0) > 0.99, 'W flies forward');
  held = new Set(['KeyW', 'ShiftLeft']); const p1 = camera.position.clone();
  for (let i = 0; i < 60; i++) rig.updateFree(1 / 60, keys(held));
  assert.ok(camera.position.distanceTo(p1) > moved.length() * 3, 'Shift is much faster');
  held = new Set(['KeyE']); const y0 = camera.position.y; for (let i = 0; i < 30; i++) rig.updateFree(1 / 60, keys(held));
  assert.ok(camera.position.y > y0 + 10, 'E goes up');
  held = new Set(['KeyQ']); const y1 = camera.position.y; for (let i = 0; i < 30; i++) rig.updateFree(1 / 60, keys(held));
  assert.ok(camera.position.y < y1 - 10, 'Q goes down');
  held = new Set(['KeyD']); const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion); const p2 = camera.position.clone();
  for (let i = 0; i < 30; i++) rig.updateFree(1 / 60, keys(held));
  assert.ok(camera.position.clone().sub(p2).normalize().dot(right) > 0.95, 'D strafes right');
  const yaw0 = rig.free.yaw;
  rig.updateFree(1 / 60, { ...keys(new Set()), mouse: { down: true, dx: 100, dy: 0 } });
  assert.ok(rig.free.yaw < yaw0, 'dragging right turns right');
  rig.updateFree(1 / 60, { ...keys(new Set()), mouse: { down: false, dx: 500, dy: 0 } });
  assert.ok(Math.abs(rig.free.yaw - (yaw0 - 100 * CAM.mouseSens)) < 1e-9, 'mouse movement without the button does nothing');
});

test('God mode: the game camera does not move while the free camera flies (game clock frozen)', () => {
  const { ship, rig } = makeRig(); rig.skipIntro();
  for (let t = 0; t < 2; t += 1 / 60) step(ship, rig, 1 / 60);
  const before = rig.solve(0).pos.clone();
  rig.enterGod();
  for (let i = 0; i < 100; i++) rig.updateFree(1 / 60, { any: () => false, axis: () => 1, mouse: { down: false, dx: 0, dy: 0 } });
  assert.ok(rig.solve(0).pos.distanceTo(before) < 1e-9);
});

test('God mode return: starts where the free camera is, flies along a Bezier, ends exactly at the game camera', () => {
  const { ship, rig, camera } = makeRig(); rig.skipIntro();
  for (let t = 0; t < 2; t += 1 / 60) step(ship, rig, 1 / 60);
  const gamePos = rig.solve(0).pos.clone();
  rig.enterGod();
  const keys = { any: (c) => (Array.isArray(c) ? c : [c]).includes('KeyW'), axis(n, p) { return this.any(p) ? 1 : 0; }, mouse: { down: false, dx: 0, dy: 0 } };
  for (let i = 0; i < 90; i++) rig.updateFree(1 / 60, keys);
  const away = camera.position.clone(); assert.ok(away.distanceTo(gamePos) > 50);
  rig.beginReturn();
  let prev = camera.position.clone(), maxStep = 0, frames = 0, done = false;
  while (!done && frames < 600) { done = rig.updateReturn(1 / 60); maxStep = Math.max(maxStep, camera.position.distanceTo(prev)); prev = camera.position.clone(); frames++; }
  assert.ok(done);
  assert.ok(Math.abs(frames / 60 - CAM.returnDuration) < 0.05, 'took ' + (frames / 60).toFixed(2) + ' s');
  assert.ok(camera.position.distanceTo(gamePos) < 1e-6, 'arrived exactly at the game camera');
  assert.ok(maxStep < 4, 'no teleport: biggest step ' + maxStep.toFixed(2));
  // and the first frame did not jump away from the free camera's last position
});

test('God mode return: the first frame continues the free camera\'s velocity (C1), it does not start from rest', () => {
  const { ship, rig, camera } = makeRig(); rig.skipIntro();
  for (let t = 0; t < 2; t += 1 / 60) step(ship, rig, 1 / 60);
  rig.enterGod();
  const keys = { any: (c) => (Array.isArray(c) ? c : [c]).includes('KeyD'), axis(n, p) { return this.any(p) ? 1 : 0; }, mouse: { down: false, dx: 0, dy: 0 } };
  for (let i = 0; i < 120; i++) rig.updateFree(1 / 60, keys);
  const p0 = camera.position.clone(); rig.updateFree(1 / 60, keys);
  const vFree = camera.position.clone().sub(p0).multiplyScalar(60);
  rig.beginReturn();
  const p1 = camera.position.clone(); rig.updateReturn(1 / 60);
  const vRet = camera.position.clone().sub(p1).multiplyScalar(60);
  assert.ok(vFree.length() > 60);
  assert.ok(vRet.distanceTo(vFree) < vFree.length() * 0.1, `free ${vFree.length().toFixed(1)} u/s vs return ${vRet.length().toFixed(1)} u/s`);
});

test('intro never flies through the ship and never whips round (angular speed stays low)', () => {
  const { ship, rig, camera } = makeRig(); rig.updateGame(0);
  let minDist = Infinity, prevQ = null, maxW = 0; const dt = 1 / 60;
  while (rig.mode === 'intro') {
    step(ship, rig, dt);
    minDist = Math.min(minDist, rel(ship, camera).length());
    const q = camera.quaternion.clone();
    if (prevQ) maxW = Math.max(maxW, 2 * Math.acos(Math.min(1, Math.abs(q.dot(prevQ)))) * 180 / Math.PI / dt);
    prevQ = q;
  }
  assert.ok(minDist > 14, 'closest approach ' + minDist.toFixed(1));
  assert.ok(maxW < 90, 'max turn rate ' + maxW.toFixed(0) + ' deg/s');
});

test('settled flag: false during the intro, true once the camera is behind the ship', () => {
  const { ship, rig } = makeRig(); rig.updateGame(0);
  assert.equal(rig.settled, false);
  for (let t = 0; t < CAM.introDuration - 0.2; t += 1 / 60) step(ship, rig, 1 / 60);
  assert.equal(rig.settled, false);
  for (let t = 0; t < 0.5; t += 1 / 60) step(ship, rig, 1 / 60);
  assert.equal(rig.settled, true);
  rig.reset(); assert.equal(rig.settled, false, 'restart replays the intro and the shield');
});
