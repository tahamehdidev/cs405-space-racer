// Engine exhaust (particle effect #2): every engine continuously sheds small glowing puffs from
// its flame tip. The puffs stay where they were born (world space), so as the ship flies on they
// form a fading trail. One InstancedMesh = one draw call for all puffs; additive blending means
// "darker" simply looks "more transparent", so fading is done by lerping the colour to black.
import * as THREE from 'three/webgpu';

const MAX_PUFFS = 240;
const RATE = 45;        // puffs per second per engine
const LIFE = 0.55;      // seconds

export class Exhaust {
  constructor(scene) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), mat, MAX_PUFFS);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
    this.pos = Array.from({ length: MAX_PUFFS }, () => new THREE.Vector3());
    this.vel = Array.from({ length: MAX_PUFFS }, () => new THREE.Vector3());
    this.life = new Float32Array(MAX_PUFFS);
    this.size = new Float32Array(MAX_PUFFS);
    this.next = 0;
    this.carry = 0;       // fractional puffs left over between frames (so the rate is frame-rate independent)
    this.dummy = new THREE.Object3D();
    this.col = new THREE.Color();
    this.hot = new THREE.Color(0xff8a30).multiplyScalar(1.6); // > 1: bright enough for bloom
    this.tip = new THREE.Vector3();
    this.clear();
  }

  clear() {
    this.life.fill(0); this.carry = 0;
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_PUFFS; i++) { this.mesh.setMatrixAt(i, hide); this.mesh.setColorAt(i, this.col.set(0)); }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  // flames: the ship's flame meshes; emitting: false while dead / frozen.
  update(dt, flames, emitting, shipSpeed = 0) {
    if (emitting && dt > 0) {
      this.carry += RATE * dt;
      const n = Math.floor(this.carry); this.carry -= n;
      for (let k = 0; k < n; k++) {
        for (const f of flames) {
          const i = this.next; this.next = (this.next + 1) % MAX_PUFFS;
          f.localToWorld(this.tip.set(0, 0, f.userData.length || 1)); // the flame's tip
          // A puff keeps ~90% of the ship's forward speed (-z) and slips back slowly (+z, about 10%), so the
          // trail stays a few units long and never flies past the chase camera sitting ~14 units behind.
          this.pos[i].copy(this.tip);
          this.vel[i].set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, -shipSpeed * 0.9 + 4 + Math.random() * 6);
          this.life[i] = LIFE * (0.7 + Math.random() * 0.3);
          this.size[i] = 0.12 + Math.random() * 0.1;
        }
      }
    }
    const d = this.dummy;
    for (let i = 0; i < MAX_PUFFS; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { d.scale.setScalar(0); d.updateMatrix(); this.mesh.setMatrixAt(i, d.matrix); continue; }
      this.pos[i].addScaledVector(this.vel[i], dt);
      const k = this.life[i] / LIFE;             // 1 -> 0
      d.position.copy(this.pos[i]); d.scale.setScalar(this.size[i] * (0.4 + 1.2 * (1 - k)) ); // puffs grow as they cool
      d.updateMatrix(); this.mesh.setMatrixAt(i, d.matrix);
      this.mesh.setColorAt(i, this.col.copy(this.hot).multiplyScalar(k * k));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
