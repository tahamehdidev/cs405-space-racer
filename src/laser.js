// The laser (spec G4): fires on Space with a limited fire rate. Each bolt is a glowing capsule
// that flies straight ahead. Every frame we test the SEGMENT the bolt travelled against every
// asteroid's bounding sphere (ray-sphere test), so a fast bolt cannot skip over a rock.
import * as THREE from 'three/webgpu';
import { beamAlphaTexture } from './textures.js';
import { segmentSphere } from './collision.js';
import { LASER_COOLDOWN, BOLT_SPEED, BOLT_RANGE, BOLT_LENGTH, MAX_BOLTS } from './config.js';

export class Laser {
  constructor(scene) {
    // beam = bright core + softer outer glow (both unlit, so they glow in the dark)
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, BOLT_LENGTH, 8).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe8e8).multiplyScalar(3) }) /* HDR core: blooms */,
    );
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, BOLT_LENGTH * 1.05, 8).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2040).multiplyScalar(2), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false,
        alphaMap: beamAlphaTexture() }), // alpha texture (T6): the glow fades out towards both ends of the beam
    );
    this.bolts = [];
    for (let i = 0; i < MAX_BOLTS; i++) {
      const g = new THREE.Group();
      g.add(core.clone(), glow.clone());
      g.visible = false;
      scene.add(g);
      this.bolts.push({ group: g, active: false, travelled: 0, prev: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) });
    }
    this.cooldown = 0.3; // also stops the key press that started / restarted the game from firing
  }

  reset() {
    for (const b of this.bolts) { b.active = false; b.group.visible = false; }
    this.cooldown = 0.3;
  }

  fire(origin) {
    const b = this.bolts.find((x) => !x.active);
    if (!b) return false;
    b.active = true; b.travelled = 0;
    b.group.visible = true;
    b.group.position.copy(origin);
    b.prev.copy(origin);
    return true;
  }

  // Moves the bolts and returns [{ asteroid }] (the index of every asteroid hit this frame).
  update(dt, input, shipPos, field, canFire) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (canFire && input.isDown('Space') && this.cooldown === 0) {
      this.fire(new THREE.Vector3(shipPos.x, shipPos.y, shipPos.z - 3.8)); // from the nose
      this.cooldown = LASER_COOLDOWN; // limited fire rate: at most 1 / LASER_COOLDOWN shots per second
    }

    const hits = [];
    for (const b of this.bolts) {
      if (!b.active) continue;
      const p0 = b.prev;
      const p1 = b.group.position.clone().addScaledVector(b.dir, BOLT_SPEED * dt); // new position = old + v * dt
      b.travelled += BOLT_SPEED * dt;

      // nearest asteroid whose sphere the segment p0 -> p1 enters this frame
      let best = -1, bestT = Infinity;
      for (let i = 0; i < field.count; i++) {
        if (!field.alive[i]) continue;
        const t = segmentSphere(p0, p1, field.pos[i], field.radius[i]);
        if (t >= 0 && t < bestT) { bestT = t; best = i; }
      }
      if (best >= 0) {
        hits.push({ asteroid: best });
        b.active = false; b.group.visible = false; // the bolt is used up
        continue;
      }
      b.group.position.copy(p1);
      b.prev.copy(p1);
      if (b.travelled > BOLT_RANGE) { b.active = false; b.group.visible = false; }
    }
    return hits;
  }
}
