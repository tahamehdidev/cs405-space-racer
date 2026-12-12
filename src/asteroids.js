// The asteroid field (spec G3). 230 asteroids drawn with InstancedMeshes: one draw call per
// (rock shape, level of detail) instead of one per asteroid. Every instance has its own transform
// (position, tumbling rotation, non-uniform scale) and its own colour (per-instance attribute).
//
// Level of detail + culling: the simulation (positions, tumbling, collisions) always covers all
// rocks, but drawing does not. Every frame draw() sorts the rocks into the meshes:
//   * rocks outside the camera frustum are not drawn at all,
//   * near rocks use the 2420-triangle shape, middle ones a 720-triangle shape, far ones 180 triangles
//     (a far rock is only a few pixels wide, so its triangles would be wasted work).
// This keeps the picture the same but removes the frame-time spikes of drawing ~550 000 triangles.
import * as THREE from 'three/webgpu';
import { generateLayout, collisionRadius } from './asteroidLayout.js';
import { ASTEROID_VARIANTS, ASTEROID_LODS, CRATERS_PER_ROCK } from './config.js';
import { makeNoise3, fbm, rng } from './proc.js';
import { asteroidTextures } from './textures.js';

// A rock shape: a finely subdivided icosphere whose vertices are pushed in/out along their own
// direction: first by 3D noise (lumpy outline), then by a few real bowl-shaped craters.
// Because the displacement depends only on the vertex direction, all copies of a shared
// vertex move identically and the mesh stays closed (no cracks). The same seed gives the same
// rock at every detail level, so switching level of detail does not change the silhouette.
// detail d gives 20 * (d + 1)^2 triangles (d = 10 -> 2420; the first version had d = 3 -> 320).
function makeRockGeometry(seed, detail) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const noise = makeNoise3(seed);
  const R = rng(seed * 7 + 1);

  // crater list: centre direction, angular radius (radians) and depth (fraction of the rock radius)
  const craters = [];
  for (let k = 0; k < CRATERS_PER_ROCK; k++) {
    const dir = new THREE.Vector3(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1).normalize();
    craters.push({ dir, size: 0.22 + 0.3 * R(), depth: 0.1 + 0.12 * R() });
  }

  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = fbm(noise, v.x * 1.8 + 5, v.y * 1.8 + 5, v.z * 1.8 + 5, 4); // 0..1
    let radius = 0.8 + 0.42 * n; // 0.80 .. 1.22 (the collision sphere has the base radius, so the lumps stick out of it by up to 22 %: bounding spheres are approximate)
    for (const c of craters) {
      const t = Math.acos(Math.min(1, v.dot(c.dir))) / c.size; // 0 at the crater centre, 1 at its rim
      if (t < 1) radius -= c.depth * (1 - t * t) * (1 - t * t);       // smooth bowl, flat at the rim
    }
    p.setXYZ(i, v.x * radius, v.y * radius, v.z * radius);
  }

  // Smooth shading without a seam. The geometry is not indexed (every triangle owns its 3 vertices),
  // so computeVertexNormals() gives each vertex its triangle's flat normal. Average the flat normals
  // of all vertices at the same position, and the surface looks round, also along the UV seam.
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const sums = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const s = sums.get(k) || new THREE.Vector3();
    s.x += n.getX(i); s.y += n.getY(i); s.z += n.getZ(i);
    sums.set(k, s);
  }
  for (let i = 0; i < p.count; i++) {
    const s = sums.get(key(i)).clone().normalize();
    n.setXYZ(i, s.x, s.y, s.z);
  }
  return geo;
}

export class AsteroidField {
  constructor(scene) {
    this.layout = generateLayout();
    this.count = this.layout.length;

    // one set of textures for all rocks: colour (sRGB), crater normal map and roughness map (linear).
    // Each instance multiplies the colour map by its own instance colour, so rocks still differ.
    const tex = asteroidTextures();
    this.textures = tex;
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.roughnessMap,
      roughness: 1, metalness: 0, color: 0xffffff,
    });

    // meshes[variant][lod]: each can hold every rock of its variant, draw() sets how many are used
    this.meshes = [];
    this.variantCount = new Array(ASTEROID_VARIANTS).fill(0);
    this.layout.forEach((a) => { this.variantCount[a.variant]++; });
    for (let v = 0; v < ASTEROID_VARIANTS; v++) {
      const perLod = ASTEROID_LODS.map((lod) => {
        const mesh = new THREE.InstancedMesh(makeRockGeometry(100 + v * 17, lod.detail), mat, this.variantCount[v]);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); // matrices are rewritten every frame
        mesh.frustumCulled = false; // we cull each rock ourselves in draw()
        mesh.count = 0;
        // Create the instance-colour buffer NOW. Three.js builds a different shader for an InstancedMesh
        // with and without instanceColor, so if the buffer first appeared when the first rock reached this
        // detail level, the shader would be recompiled in the middle of play: one long frame (a hitch).
        mesh.setColorAt(0, new THREE.Color(0xffffff));
        scene.add(mesh);
        return mesh;
      });
      this.meshes.push(perLod);
    }
    this.allMeshes = this.meshes.flat();

    // per-asteroid runtime state
    this.pos = this.layout.map((a) => new THREE.Vector3(...a.pos));
    this.quat = this.layout.map((a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...a.axis), a.phase));
    this.axis = this.layout.map((a) => new THREE.Vector3(...a.axis));
    this.radius = this.layout.map(collisionRadius);
    this.alive = new Array(this.count).fill(true);

    // per-instance colour (the "per-instance attribute" the spec asks for)
    this.colors = this.layout.map((a) => new THREE.Color().setHSL(a.hsl[0], a.hsl[1], a.hsl[2]));

    this.dummy = new THREE.Object3D();
    this.dq = new THREE.Quaternion();
    this.frustum = new THREE.Frustum();
    this.projView = new THREE.Matrix4();
    this.sphere = new THREE.Sphere();
    this.drawn = 0; // how many rocks the last draw() sent to the GPU (shown in tests / debugging)
    this.reset();
  }

  reset() {
    this.layout.forEach((a, i) => {
      this.pos[i].set(...a.pos);
      this.quat[i].setFromAxisAngle(this.axis[i], a.phase);
      this.alive[i] = true;
    });
  }

  destroy(i) { this.alive[i] = false; }

  // dt: game seconds. Drift and tumble: position += velocity * dt, rotation += spin * dt.
  // Only the simulation state changes here; draw() turns it into instance matrices.
  update(dt) {
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const a = this.layout[i];
      this.pos[i].x += a.vel[0] * dt; this.pos[i].y += a.vel[1] * dt; this.pos[i].z += a.vel[2] * dt;
      this.dq.setFromAxisAngle(this.axis[i], a.spin * dt); // small rotation this frame
      this.quat[i].premultiply(this.dq);
    }
  }

  // Called once per frame, right before rendering, with the camera that will render.
  // Picks the level of detail of every living rock and skips rocks outside the view.
  draw(camera) {
    camera.updateMatrixWorld();
    this.projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
    const cam = camera.position;
    const used = this.allMeshes.map(() => 0); // instances written so far in each mesh
    const d = this.dummy;
    let drawn = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const a = this.layout[i];
      const r = this.radius[i] * 1.25; // generous bound: stretch and the lumpy outline
      this.sphere.center.copy(this.pos[i]); this.sphere.radius = r;
      if (!this.frustum.intersectsSphere(this.sphere)) continue; // outside the view: not drawn
      const dist = cam.distanceTo(this.pos[i]) - r;
      let lod = 0;
      while (lod < ASTEROID_LODS.length - 1 && dist > ASTEROID_LODS[lod].dist) lod++;
      const mi = a.variant * ASTEROID_LODS.length + lod;
      const mesh = this.allMeshes[mi];
      const k = used[mi]++;
      d.position.copy(this.pos[i]);
      d.quaternion.copy(this.quat[i]);
      d.scale.set(a.radius * a.stretch[0], a.radius * a.stretch[1], a.radius * a.stretch[2]);
      d.updateMatrix();
      mesh.setMatrixAt(k, d.matrix);
      mesh.setColorAt(k, this.colors[i]);
      drawn++;
    }
    this.allMeshes.forEach((m, mi) => {
      m.count = used[mi];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
    this.drawn = drawn;
  }

  colorOf(i) { return this.colors[i].clone(); }

  get aliveCount() { return this.alive.reduce((n, a) => n + (a ? 1 : 0), 0); }
}
