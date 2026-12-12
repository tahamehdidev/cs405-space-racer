// Particle effects: explosions (fragments + a flash). One InstancedMesh draws all fragments
// in a single draw call; each fragment is a small tetrahedron with its own position, velocity,
// life and colour (per-instance colour attribute).
import * as THREE from 'three/webgpu';
import { glowTexture } from './textures.js';

const MAX_FRAGMENTS = 1200;
const MAX_FLASHES = 10;
const COOL = new THREE.Color(0x401000); // fragments cool towards this dark red

export class Particles {
  constructor(scene) {
    const geo = new THREE.TetrahedronGeometry(1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff }); // unlit: bright debris; colour comes per instance
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_FRAGMENTS);
    this.mesh.frustumCulled = false; // instances move; the shared bounding sphere would be wrong
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);

    // per-fragment state
    this.pos = Array.from({ length: MAX_FRAGMENTS }, () => new THREE.Vector3());
    this.vel = Array.from({ length: MAX_FRAGMENTS }, () => new THREE.Vector3());
    this.life = new Float32Array(MAX_FRAGMENTS);     // seconds left; <= 0 means free
    this.maxLife = new Float32Array(MAX_FRAGMENTS);
    this.size = new Float32Array(MAX_FRAGMENTS);
    this.spin = new Float32Array(MAX_FRAGMENTS);
    this.baseColor = Array.from({ length: MAX_FRAGMENTS }, () => new THREE.Color());
    this.next = 0;

    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_FRAGMENTS; i++) {
      this.mesh.setMatrixAt(i, hide);
      this.mesh.setColorAt(i, this.tmpColor.set(0xffffff));
    }

    // expanding flash sprites (additive, fade out). The sprite's picture has an ALPHA channel:
    // a soft round glow that is opaque in the middle and transparent at the rim (spec T6).
    this.flashes = [];
    const glow = glowTexture();
    for (let i = 0; i < MAX_FLASHES; i++) {
      const m = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      m.visible = false;
      scene.add(m);
      this.flashes.push({ mesh: m, t: 0, dur: 0.35, size: 1 });
    }
    this.nextFlash = 0;
  }

  // Explosion at `at`; `size` is roughly the radius of what blew up; tint is the rock/ship colour.
  explode(at, size, tint = new THREE.Color(0xffa050), count = 45) {
    for (let k = 0; k < count; k++) {
      const i = this.next; this.next = (this.next + 1) % MAX_FRAGMENTS; // ring buffer: reuse the oldest slot
      this.pos[i].copy(at);
      // random direction on a sphere (normalised Gaussian-ish vector)
      this.vel[i].set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()
        .multiplyScalar((0.8 + Math.random() * 2.2) * (10 + size * 3));
      this.maxLife[i] = this.life[i] = 0.7 + Math.random() * 0.9;
      this.size[i] = size * (0.08 + Math.random() * 0.18);
      this.spin[i] = Math.random() * 6;
      // mix of the tint, hot orange and white sparks
      const c = this.baseColor[i];
      const r = Math.random();
      if (r < 0.4) c.copy(tint); else if (r < 0.8) c.set(0xff8a2a); else c.set(0xfff2c0);
    }
    const f = this.flashes[this.nextFlash]; this.nextFlash = (this.nextFlash + 1) % MAX_FLASHES;
    f.t = 0; f.size = size * 2.4; f.mesh.position.copy(at); f.mesh.visible = true;
  }

  update(dt) {
    const d = this.dummy;
    for (let i = 0; i < MAX_FRAGMENTS; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { d.scale.setScalar(0); d.updateMatrix(); this.mesh.setMatrixAt(i, d.matrix); continue; }
      this.pos[i].addScaledVector(this.vel[i], dt);   // all motion = velocity * dt
      this.vel[i].multiplyScalar(Math.exp(-1.2 * dt)); // drag
      const k = this.life[i] / this.maxLife[i];        // 1 -> 0
      d.position.copy(this.pos[i]);
      d.rotation.set(this.spin[i] * k, this.spin[i] * 0.7 * k, 0);
      d.scale.setScalar(this.size[i] * (0.3 + 0.7 * k)); // shrink as it fades
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      // colour cools from bright to dark red over its life
      this.tmpColor.copy(this.baseColor[i]).lerp(COOL, 1 - k);
      this.mesh.setColorAt(i, this.tmpColor);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    for (const f of this.flashes) {
      if (!f.mesh.visible) continue;
      f.t += dt;
      const k = f.t / f.dur;
      if (k >= 1) { f.mesh.visible = false; continue; }
      f.mesh.scale.setScalar(f.size * 2 * (0.3 + k)); // sprite is 1 unit wide (a sphere of radius 1 was 2)
      f.mesh.material.opacity = 0.9 * (1 - k) * (1 - k);
    }
  }

  clear() {
    this.life.fill(0);
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_FRAGMENTS; i++) this.mesh.setMatrixAt(i, hide);
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const f of this.flashes) f.mesh.visible = false;
  }
}
