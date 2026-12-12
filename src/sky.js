// The sky (spec T3): a big sphere seen from the inside, painted with a star + nebula picture.
// It is drawn without depth writes and re-centred on the camera every frame, so it always
// surrounds the viewer and never gets closer or farther however far the ship flies.
import * as THREE from 'three/webgpu';
import { positionGeometry } from 'three/tsl';
import { skyTexture } from './textures.js';
import { sphUV, seamSafeSample } from './planet.js';
import { CAM_FAR } from './config.js';

export class Sky {
  constructor(scene) {
    this.texture = skyTexture();
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false });
    // direction from the sphere centre to this pixel -> equirectangular lookup (same sphUV as the planet)
    material.colorNode = seamSafeSample(this.texture, sphUV(positionGeometry.normalize()));
    // radius well inside the far plane (a sphere beyond it would be clipped)
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(CAM_FAR * 0.9, 48, 24), material);
    this.mesh.renderOrder = -1000; // drawn first; everything else paints over it
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  follow(camera) { this.mesh.position.copy(camera.position); }
}
