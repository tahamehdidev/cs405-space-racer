// All game camera motion (spec S2, S4): position history, intro fly-in, chase camera, C-key view switch
// and God mode (free camera + Bézier return). Every curve is evaluated by our own code in bezier.js.
import * as THREE from 'three/webgpu';
import { CubicBezier, c1Path, deCasteljau, rebuildFromVelocity } from './bezier.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const CAM = {
  // chase camera: the trail is a Bezier through the ship's positions 0.36, 0.24, 0.12, 0 s ago
  // (plus the offset below); we sit at parameter tauPos on it, so we lag behind the ship.
  chaseBase: V(0, 3.0, 6),          // fixed offset above and behind the ship
  chaseLookAhead: V(0, 0.5, -30),   // the camera looks at a point this far ahead of the ship
  trailDt: 0.12, tauPos: 0.75, tauLook: 0.9,
  // cockpit view, in the hull's local coordinates (hull length runs along z, the nose is at -z)
  cockpitPos: V(0, 0.8, -1.5),   // inside the canopy glass, so the nose cone is visible below the horizon
  cockpitLook: V(0, 0.55, -60),
  // intro waypoints in the ship's local frame (a fly-by from ahead on the right, over to behind)
  // The shot opens BEHIND and to the right of the ship, looking past it, so the planet (far ahead) is in
  // view from the very first frame (spec G2), then sweeps in and settles behind the ship.
  introWaypoints: [V(50, 22, 95), V(36, 13, 58), V(17, 7, 32)],
  introLookStart: V(0, 1, -45),
  introDuration: 4.5, viewDuration: 1.2, skipDuration: 0.7, returnDuration: 1.6,
  // God mode
  freeSpeed: 80, freeFast: 6, mouseSens: 0.0035,
};

const clamp = THREE.MathUtils.clamp;
const smooth = (x) => x * x * (3 - 2 * x);     // smoothstep on 0…1

// Module-level temporaries: no allocation per frame.
const _tmp = new THREE.Vector3();
const _past = new THREE.Vector3();
const _pp = [0, 1, 2, 3].map(() => new THREE.Vector3());   // chase position control points
const _pl = [0, 1, 2, 3].map(() => new THREE.Vector3());   // chase look control points
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _want = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _look = new THREE.Vector3();

// --------------------------------------------------------------------------
// 1. PositionHistory: "where was the ship 0.12 s ago?"
// --------------------------------------------------------------------------
export class PositionHistory {
  constructor() {
    this.t = [];   // times
    this.p = [];   // positions (clones)
  }

  clear() {
    this.t.length = 0;
    this.p.length = 0;
  }

  // Store a time and a clone of the position; drop samples older than ~2.5 s,
  // but always keep at least 2 samples.
  push(time, pos) {
    this.t.push(time);
    this.p.push(pos.clone());
    while (this.t.length > 2 && this.t[0] < time - 2.5) {
      this.t.shift();
      this.p.shift();
    }
  }

  at(time, out = new THREE.Vector3()) {
    const n = this.t.length;
    if (n === 0) return out.set(0, 0, 0);
    if (time <= this.t[0]) return out.copy(this.p[0]);
    if (time >= this.t[n - 1]) return out.copy(this.p[n - 1]);
    // find i with t[i] <= time < t[i+1] (queries are near the end, so scan backwards)
    let i = n - 2;
    while (i > 0 && this.t[i] > time) i--;
    const t0 = this.t[i], t1 = this.t[i + 1];
    const f = t1 > t0 ? (time - t0) / (t1 - t0) : 0;       // guard against dividing by zero
    return out.lerpVectors(this.p[i], this.p[i + 1], f);
  }
}

// --------------------------------------------------------------------------
// CameraRig
// --------------------------------------------------------------------------
// The ship never yaws, so its axes stay parallel to the world's (−z forward,
// +y up). Every camera position is stored as an OFFSET from the ship; the world
// pose is ship.position + offset, so a curve in offsets follows the ship for free.
export class CameraRig {
  constructor(camera, ship) {
    this.camera = camera;
    this.ship = ship;                  // .root, .hull, .position (Vector3), .speed

    this.history = new PositionHistory();

    this.mode = 'intro';               // 'intro' | 'transition' | 'view'
    this.settled = false;
    this.view = 'chase';               // 'chase' | 'cockpit'
    this.time = 0;
    this.upBlend = 0;

    // where the current view wants the camera, as offsets from the ship
    this.liveOffset = new THREE.Vector3();
    this.liveLook = new THREE.Vector3();
    this.liveUp = new THREE.Vector3(0, 1, 0);

    // the camera's current offsets and their velocities (units per second)
    this.offset = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.prevOffset = new THREE.Vector3();
    this.prevLook = new THREE.Vector3();
    this.offsetVel = new THREE.Vector3();
    this.lookVel = new THREE.Vector3();

    this.curve = null;                 // PiecewiseBezier (intro) or CubicBezier (transition)
    this.lookCurve = null;             // CubicBezier
    this.s = 0;                        // progress 0…1
    this.T = 1;                        // duration of the current curve, seconds

    // God mode
    this.free = {
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
    };
    this.freeActive = false;
    this.returning = null;

    this.reset();
  }

  // ------------------------------------------------------------ reset
  // Start or restart of the game camera.
  reset() {
    const ship = this.ship;
    this.freeActive = false;
    this.returning = null;
    this.settled = false;
    this.time = 0;
    this.view = 'chase';
    this.upBlend = 0;

    // Seed the history as if the ship had been flying straight ahead (−z) at
    // its speed, so the chase camera has a past at frame 0.
    this.history.clear();
    for (let k = 30; k >= 0; k--) {
      _tmp.set(ship.position.x, ship.position.y, ship.position.z + ship.speed * k * 0.05);
      this.history.push(-k * 0.05, _tmp);
    }

    this.computeLive();

    // Intro position: 3 segments with C¹ joints, starting and ending at rest.
    const W = CAM.introWaypoints.map((w) => w.clone());
    W.push(this.liveOffset.clone());
    this.curve = c1Path(W);

    // Intro look-at: look past the ship at first, ease onto the chase look.
    this.lookCurve = new CubicBezier(CAM.introLookStart, CAM.introLookStart, this.liveLook, this.liveLook);

    this.mode = 'intro';
    this.s = 0;
    this.T = CAM.introDuration;

    this.curve.at(0, this.offset);
    this.look.copy(CAM.introLookStart);
    this.prevOffset.copy(this.offset);
    this.prevLook.copy(this.look);
    this.offsetVel.set(0, 0, 0);
    this.lookVel.set(0, 0, 0);
  }

  // ------------------------------------------------------- computeLive
  // Where the current view wants the camera, as offsets from the ship.
  computeLive() {
    const ship = this.ship;
    ship.root.updateMatrixWorld(true);

    if (this.view === 'cockpit') {
      // hull-local → world, then subtract the ship's position
      this.liveOffset.copy(CAM.cockpitPos);
      ship.hull.localToWorld(this.liveOffset).sub(ship.position);
      this.liveLook.copy(CAM.cockpitLook);
      ship.hull.localToWorld(this.liveLook).sub(ship.position);
      this.liveUp.set(0, 1, 0).transformDirection(ship.hull.matrixWorld);
    } else {
      // Two cubic Béziers through the ship's past: 0.36, 0.24, 0.12 and 0 s ago.
      for (let i = 0; i < 4; i++) {
        this.history.at(this.time - (3 - i) * CAM.trailDt, _past);
        _pp[i].copy(_past).add(CAM.chaseBase);
        _pl[i].copy(_past).add(CAM.chaseLookAhead);
      }
      deCasteljau(_pp[0], _pp[1], _pp[2], _pp[3], CAM.tauPos, this.liveOffset).sub(ship.position);
      deCasteljau(_pl[0], _pl[1], _pl[2], _pl[3], CAM.tauLook, this.liveLook).sub(ship.position);
      this.liveUp.set(0, 1, 0);
    }
  }

  // ------------------------------------------------------------- solve
  // One frame of the game camera. dt in game seconds; dt = 0 just computes the
  // pose (used while frozen). Returns a pose { pos, look, up }.
  solve(dt) {
    const ship = this.ship;

    if (dt > 0) {
      this.time += dt;
      this.history.push(this.time, ship.position);
    }

    this.computeLive();

    if (dt > 0) {
      const target = this.view === 'cockpit' ? 1 : 0;
      this.upBlend += (target - this.upBlend) * (1 - Math.exp(-4 * dt));
    }

    if (this.mode === 'intro' || this.mode === 'transition') {
      if (dt > 0) this.s = Math.min(1, this.s + dt / this.T);   // the dt / duration rule

      // The curve's end must follow the ship: pin the last segment's p3 and p2.
      const last = this.mode === 'intro'
        ? this.curve.segments[this.curve.segments.length - 1]
        : this.curve;
      last.p3.copy(this.liveOffset);
      last.p2.copy(this.liveOffset);
      this.lookCurve.p3.copy(this.liveLook);
      this.lookCurve.p2.copy(this.liveLook);

      this.curve.at(this.s, this.offset);
      this.lookCurve.at(this.s, this.look);

      if (this.s >= 1) {
        this.settled = true;
        this.mode = 'view';
        this.offset.copy(this.liveOffset);
        this.look.copy(this.liveLook);
      }
    } else {
      this.offset.copy(this.liveOffset);
      this.look.copy(this.liveLook);
    }

    // Camera velocity, needed by the rebuild (C-key switch).
    if (dt > 0) {
      this.offsetVel.subVectors(this.offset, this.prevOffset).divideScalar(dt);
      this.lookVel.subVectors(this.look, this.prevLook).divideScalar(dt);
      this.prevOffset.copy(this.offset);
      this.prevLook.copy(this.look);
    }

    return {
      pos: new THREE.Vector3().addVectors(ship.position, this.offset),
      look: new THREE.Vector3().addVectors(ship.position, this.look),
      up: new THREE.Vector3(0, 1, 0).lerp(this.liveUp, this.upBlend).normalize(),
    };
  }

  apply(pose) {
    this.camera.position.copy(pose.pos);
    this.camera.up.copy(pose.up);
    this.camera.lookAt(pose.look);
  }

  updateGame(dt) {
    this.apply(this.solve(dt));
  }

  // -------------------------------------------- C-key switch, skip intro
  startTransition(view, T) {
    this.view = view;
    this.computeLive();
    this.mode = 'transition';
    this.s = 0;
    this.T = T;
    // Leave at exactly the speed the camera already has; clone what we pass.
    this.curve = rebuildFromVelocity(this.offset.clone(), this.offsetVel.clone(), this.liveOffset.clone(), T);
    this.lookCurve = rebuildFromVelocity(this.look.clone(), this.lookVel.clone(), this.liveLook.clone(), T);
  }

  toggleView() {
    this.startTransition(this.view === 'chase' ? 'cockpit' : 'chase', CAM.viewDuration);
  }

  skipIntro() {
    if (this.mode !== 'intro') return;
    this.startTransition(this.view, CAM.skipDuration);
  }

  // ======================================================================
  // Part 4 — God mode. dt is REAL seconds in updateFree and updateReturn:
  // the game clock is stopped, but the camera must still move.
  // ======================================================================

  // Turn the game camera's current pose into the free camera's starting state.
  enterGod() {
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const f = this.free;
    f.pos.copy(this.camera.position);
    f.vel.set(0, 0, 0);
    f.yaw = Math.atan2(-dir.x, -dir.z);            // yaw 0 = looking down −z
    f.pitch = Math.asin(clamp(dir.y, -1, 1));      // clamp: rounding can leave [−1, 1]
    this.freeActive = true;
    this.returning = null;
  }

  // yaw and pitch → direction. yaw = 0, pitch = 0 gives (0, 0, −1).
  freeForward(out = new THREE.Vector3()) {
    const { yaw, pitch } = this.free;
    const cp = Math.cos(pitch);
    return out.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
  }

  // One frame of the free camera.
  updateFree(dt, input) {
    const f = this.free;

    // look: drag only
    if (input.mouse.down) {
      f.yaw -= input.mouse.dx * CAM.mouseSens;
      f.pitch = clamp(f.pitch - input.mouse.dy * CAM.mouseSens, -1.55, 1.55);   // just under ±90°
    }

    // directions: strafing is flat, so it does not tilt with pitch
    const fwd = this.freeForward(_fwd);
    _right.set(Math.cos(f.yaw), 0, -Math.sin(f.yaw));

    const speed = CAM.freeSpeed * (input.any(['ShiftLeft', 'ShiftRight']) ? CAM.freeFast : 1);

    _want.set(0, 0, 0)
      .addScaledVector(fwd, input.axis('KeyS', 'KeyW'))
      .addScaledVector(_right, input.axis('KeyA', 'KeyD'))
      .addScaledVector(_up, input.axis('KeyQ', 'KeyE'));
    if (_want.lengthSq() > 1) _want.normalize();   // diagonals are not faster
    _want.multiplyScalar(speed);

    // frame-rate-independent easing; free.vel is kept (beginReturn uses it)
    f.vel.lerp(_want, 1 - Math.exp(-12 * dt));
    f.pos.addScaledVector(f.vel, dt);

    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(f.pos);
    _look.copy(f.pos).add(fwd);
    this.camera.lookAt(_look);
  }

  // Build the Bézier from the free camera back to the game camera.
  beginReturn() {
    const T = CAM.returnDuration;
    const f = this.free;
    const pose = this.solve(0);                    // dt = 0: just the pose, the game is frozen

    const fwd = this.freeForward(_fwd);
    const lookStart = f.pos.clone().addScaledVector(fwd, 80);   // 80 units ahead of the free camera

    // the position curve leaves with the free camera's real velocity: no jerk
    const curve = rebuildFromVelocity(f.pos.clone(), f.vel.clone(), pose.pos.clone(), T);
    const lookCurve = rebuildFromVelocity(lookStart, new THREE.Vector3(), pose.look.clone(), T);

    this.returning = { s: 0, T, curve, lookCurve };
    this.freeActive = false;
  }

  // Returns true when the camera has arrived (the game then resumes).
  updateReturn(dt) {
    const r = this.returning;
    if (!r) return true;

    r.s = Math.min(1, r.s + dt / r.T);             // dt / duration

    // the game camera can still change slightly: the curve's end follows it
    const pose = this.solve(0);
    r.curve.p3.copy(pose.pos);
    r.curve.p2.copy(pose.pos);
    r.lookCurve.p3.copy(pose.look);
    r.lookCurve.p2.copy(pose.look);

    const pos = r.curve.at(r.s);
    const look = r.lookCurve.at(r.s);
    const up = new THREE.Vector3(0, 1, 0).lerp(pose.up, smooth(r.s)).normalize();
    this.apply({ pos, look, up });

    if (r.s >= 1) {
      this.returning = null;
      this.apply(pose);                            // snap exactly to the game camera
      return true;
    }
    return false;
  }
}
