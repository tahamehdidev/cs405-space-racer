// The player's ship: a scene graph (spec S1) plus the flight controls (spec G1).
//
// Scene graph (hull > wing > engine > flame = 4 levels below `root`, 5 from the scene):
//   root (Group: position in the world, faces -z)
//    └ hull (Mesh: fuselage; banks/pitches with steering)          level 1
//        ├ nose (Mesh)  cockpit (Mesh)  fin (Mesh)
//        ├ wingL / wingR (Mesh, flap up and down: ANIMATED)         level 2
//        │   └ engineL / engineR (Mesh pods)                         level 3
//        │       ├ ring (Mesh, spins: ANIMATED)                      level 4
//        │       └ flame (Mesh cone, flickers: ANIMATED)             level 4
//        └ mainEngine (Mesh) └ mainFlame (Mesh, flickers)
// A child's transform is relative to its parent, so moving `root` moves everything, and rolling
// the hull rolls wings, engines and flames with it.
import * as THREE from 'three/webgpu';
import { shipTextures } from './textures.js';
import {
  SPEED_MIN, SPEED_MAX, SPEED_START, SPEED_ACCEL,
  STEER_SPEED, STEER_SMOOTH, LIMIT_X, LIMIT_Y,
} from './config.js';

// Painted textures (spec T1/T4/T6): colour (sRGB) + normal map + roughness/metalness map (linear)
// + emissive map (sRGB). All maps use the geometry's own UVs.
function texturedMaterial(set, emissiveIntensity = 1.2) {
  return new THREE.MeshStandardMaterial({
    map: set.map,
    normalMap: set.normalMap,
    roughnessMap: set.rmMap, roughness: 1,   // roughness = 1.0 * map.g
    metalnessMap: set.rmMap, metalness: 0.4, // metalness = 0.4 * map.b (no environment map, so full metal would look black)
    emissiveMap: set.emissiveMap, emissive: 0xffffff, emissiveIntensity,
  });
}
const glassMat = () => new THREE.MeshStandardMaterial({ color: 0x66ccff, metalness: 0.9, roughness: 0.1, emissive: 0x112a40 });
// flames: unlit and bright (they are light sources, not lit surfaces)
const flameMat = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa040).multiplyScalar(2.2) }); // >1 = HDR: it blooms

export class Ship {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);

    // texture sets (painted once, shared by the parts that use them)
    const hullSet = shipTextures({ base: [190, 198, 212], stripe: [200, 60, 40], text: '405', cols: 8, rows: 6, seed: 3 });
    const wingSetL = shipTextures({ base: [58, 95, 158], stripe: [235, 235, 245], nav: 'red', cols: 4, rows: 3, seed: 7 });
    const wingSetR = shipTextures({ base: [58, 95, 158], stripe: [235, 235, 245], nav: 'green', cols: 4, rows: 3, seed: 8 });
    const engineSet = shipTextures({ base: [70, 74, 84], glowBand: true, cols: 6, rows: 4, seed: 9 });
    const hullMat = () => texturedMaterial(hullSet);
    const wingMat = () => texturedMaterial(wingSetL, 1.5);
    const darkMat = () => texturedMaterial(engineSet, 1.5);

    // --- hull (level 1) ---------------------------------------------------
    const hullGeo = new THREE.CylinderGeometry(0.6, 0.8, 4, 20);
    hullGeo.rotateX(Math.PI / 2); // cylinder axis y -> z (ship length along z)
    this.hull = new THREE.Mesh(hullGeo, hullMat());
    this.root.add(this.hull);

    const noseGeo = new THREE.ConeGeometry(0.6, 1.8, 20);
    noseGeo.rotateX(-Math.PI / 2); // tip -> -z (forward)
    const nose = new THREE.Mesh(noseGeo, hullMat());
    nose.position.z = -2.9;
    this.hull.add(nose);

    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), glassMat());
    cockpit.scale.set(0.9, 0.8, 1.7);
    cockpit.position.set(0, 0.5, -0.9);
    this.hull.add(cockpit);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 1.3), wingMat());
    fin.position.set(0, 0.8, 1.5);
    this.hull.add(fin);

    // main engine at the back of the hull
    const mainEngine = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.8, 16).rotateX(Math.PI / 2), darkMat());
    mainEngine.position.z = 2.3;
    this.hull.add(mainEngine);
    this.mainFlame = this.makeFlame(0.38, 2.2);
    this.mainFlame.position.z = 1.3; // flame cone, tip pointing backwards (+z), attached to the engine
    mainEngine.add(this.mainFlame);

    // --- wings (level 2), engine pods (level 3), rings + flames (level 4) ----------
    this.wings = [];
    this.flames = [this.mainFlame];
    this.rings = [];
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.12, 1.7), texturedMaterial(side < 0 ? wingSetL : wingSetR, 1.5));
      wing.position.set(side * 1.8, -0.1, 0.6);
      wing.rotation.y = side * -0.25; // swept back
      this.hull.add(wing);
      this.wings.push({ mesh: wing, side });

      const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, 1.6, 14).rotateX(Math.PI / 2), darkMat());
      engine.position.set(side * 1.2, 0, 0.3);
      wing.add(engine);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.06, 8, 20), hullMat());
      ring.position.z = -0.8; // intake ring on the front of the pod, spins about the pod axis
      engine.add(ring);
      this.rings.push(ring);

      const flame = this.makeFlame(0.28, 1.6);
      flame.position.z = 1.2;
      engine.add(flame);
      this.flames.push(flame);
    }

    // --- flight state -------------------------------------------------------
    this.speed = SPEED_START;
    this.vx = 0; // sideways velocities (units / s)
    this.vy = 0;
    this.time = 0; // animation clock (game time)
    this.reset();
  }

  // Cone whose tip points backwards (+z): the exhaust.
  makeFlame(radius, length) {
    const geo = new THREE.ConeGeometry(radius, length, 12).rotateX(Math.PI / 2); // tip +y -> +z
    geo.translate(0, 0, length / 2); // base at the origin, tip at +length
    const m = new THREE.Mesh(geo, flameMat());
    m.userData.length = length; // the exhaust particles are born at the tip
    return m;
  }

  reset() {
    this.root.position.set(0, 0, 0);
    this.hull.rotation.set(0, 0, 0);
    this.speed = SPEED_START;
    this.vx = this.vy = 0;
    this.time = 0;
  }

  get position() { return this.root.position; }

  // dt: game seconds (0 when frozen). All motion is speed * dt.
  update(dt, input) {
    // Speed: E faster, Q slower, always between SPEED_MIN (> 0: cannot stop) and SPEED_MAX.
    const dSpeed = input.axis('KeyQ', 'KeyE'); // E faster, Q slower
    this.speed = THREE.MathUtils.clamp(this.speed + dSpeed * SPEED_ACCEL * dt, SPEED_MIN, SPEED_MAX);

    // Steering: the target sideways speed comes from the arrow keys; the actual speed eases
    // towards it (exponential smoothing), which makes the ship feel like it has inertia.
    const tx = input.axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']) * STEER_SPEED; // arrows or A / D
    const ty = input.axis(['ArrowDown', 'KeyS'], ['ArrowUp', 'KeyW']) * STEER_SPEED;   // arrows or W / S
    const k = 1 - Math.exp(-STEER_SMOOTH * dt); // frame-rate independent smoothing factor
    this.vx += (tx - this.vx) * k;
    this.vy += (ty - this.vy) * k;

    const p = this.root.position;
    p.x = THREE.MathUtils.clamp(p.x + this.vx * dt, -LIMIT_X, LIMIT_X);
    p.y = THREE.MathUtils.clamp(p.y + this.vy * dt, -LIMIT_Y, LIMIT_Y);
    // At the edge of the flight box the ship stops sliding sideways. Without this the stored speed
    // stays at full while the position is pinned: the ship looks stuck and banked, and then takes
    // ~0.3 s to turn around when you tap the opposite key (feels like lag / a glitch).
    if ((p.x === LIMIT_X && this.vx > 0) || (p.x === -LIMIT_X && this.vx < 0)) this.vx = 0;
    if ((p.y === LIMIT_Y && this.vy > 0) || (p.y === -LIMIT_Y && this.vy < 0)) this.vy = 0;
    p.z -= this.speed * dt; // forward is -z; the ship never stops

    // Visual lean: roll into turns, pitch with climbs (purely cosmetic)
    this.hull.rotation.z = -this.vx / STEER_SPEED * 0.55;
    this.hull.rotation.x = this.vy / STEER_SPEED * 0.3;

    this.animate(dt);
  }

  // Animated parts (spec S1): wing flaps, spinning intake rings, flickering exhaust.
  animate(dt) {
    this.time += dt;
    const t = this.time;
    for (const w of this.wings) w.mesh.rotation.z = w.side * Math.sin(t * 2.0) * 0.06; // gentle flap
    for (const r of this.rings) r.rotation.z += dt * 9;                                  // spin
    const boost = (this.speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN);                    // 0..1
    this.flames.forEach((f, i) => {
      const flicker = 0.85 + 0.15 * Math.sin(t * 40 + i * 1.7) + 0.05 * Math.sin(t * 91 + i);
      f.scale.set(1, 1, (0.6 + 0.9 * boost) * flicker); // longer flame at higher speed
    });
  }
}
