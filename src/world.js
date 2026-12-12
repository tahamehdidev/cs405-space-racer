// The game world: ship, planet, sky, star and lights, asteroids, laser, particles. Owns the rules:
// laser hits, ship/asteroid collisions, lives, score and the win test.
import * as THREE from 'three/webgpu';
import { Ship } from './ship.js';
import { Planet } from './planet.js';
import { AsteroidField } from './asteroids.js';
import { Laser } from './laser.js';
import { Particles } from './particles.js';
import { Exhaust } from './exhaust.js';
import { Sky } from './sky.js';
import { spheresOverlap } from './collision.js';
import {
  PLANET_POS, PLANET_RADIUS, WIN_RADIUS, STAR_DIR, STAR_DISTANCE, STAR_RADIUS,
  SHIP_RADIUS, START_LIVES, INVULN_TIME,
} from './config.js';

export class World {
  constructor(scene) {
    this.scene = scene;
    this.ship = new Ship(scene);
    this.sky = new Sky(scene);
    this.planet = new Planet(scene);
    this.asteroids = new AsteroidField(scene);
    this.laser = new Laser(scene);
    this.particles = new Particles(scene);
    this.exhaust = new Exhaust(scene);
    this.onHit = () => {}; // set by the game: called when an asteroid hits the ship (HUD flash)

    // --- the star (spec S3): a directional light plus a visible glowing sphere ---------
    // A directional light has only a direction (parallel rays), which is right for a star
    // that is far away: STAR_DIR points from the scene towards it.
    this.sun = new THREE.DirectionalLight(0xfff2dd, 3.2);
    this.sun.position.copy(STAR_DIR).multiplyScalar(1000); // light travels from here towards the origin
    scene.add(this.sun);
    scene.add(new THREE.AmbientLight(0x6070a0, 0.35)); // a little fill so the night side is not pure black

    this.star = new THREE.Mesh(
      new THREE.SphereGeometry(STAR_RADIUS, 32, 16),
      new THREE.MeshBasicMaterial({ color: 0xfff0c0 }),
    );
    this.star.position.copy(STAR_DIR).multiplyScalar(STAR_DISTANCE);
    scene.add(this.star);

    this.reset();
  }

  reset() {
    this.lives = START_LIVES;
    this.score = 0;
    this.invuln = 0;            // seconds of invulnerability left (spec G5)
    this.shielded = true;       // true during the intro fly-in: no asteroid damage until the camera is behind the ship (set by the game)
    this.reachedPlanet = false;
    this.ship.reset();
    this.ship.root.visible = true;
    this.asteroids.reset();
    this.laser.reset();
    this.particles.clear();
    this.exhaust.clear();
    this.distance = this.distanceToPlanetSurface();
  }

  distanceToPlanetCentre() { return this.ship.position.distanceTo(PLANET_POS); }
  distanceToPlanetSurface() { return this.distanceToPlanetCentre() - PLANET_RADIUS; }

  // dt = game seconds (already 0 when frozen). All motion is speed * dt (spec Section 2).
  update(dt, input) {
    this.ship.update(dt, input);
    this.planet.update(dt);
    this.asteroids.update(dt);

    // --- laser: bolts move and are tested against every asteroid sphere (segment test) ---
    const canFire = dt > 0 && this.lives > 0; // never fires while the game is frozen
    for (const hit of this.laser.update(dt, input, this.ship.position, this.asteroids, canFire)) {
      this.explodeAsteroid(hit.asteroid);
      this.score += 1; // spec G6: score = asteroids destroyed by the laser
    }

    // --- ship vs asteroids: sphere-sphere test |c1 - c2| < r1 + r2 ---
    if (dt > 0 && this.lives > 0) {
      this.invuln = Math.max(0, this.invuln - dt);
      if (this.invuln === 0 && !this.shielded) {
        const f = this.asteroids;
        for (let i = 0; i < f.count; i++) {
          if (!f.alive[i]) continue;
          if (spheresOverlap(this.ship.position, SHIP_RADIUS, f.pos[i], f.radius[i])) {
            this.explodeAsteroid(i); // the asteroid is destroyed...
            this.lives -= 1;         // ...and costs one life (no score for it)
            this.invuln = INVULN_TIME; // ~2 s of invulnerability, so a cluster cannot take all lives at once
            this.onHit();
            if (this.lives <= 0) {   // out of lives: the ship blows up
              this.particles.explode(this.ship.position, 6, new THREE.Color(0xb8c4d6), 120);
              this.ship.root.visible = false;
            }
            break; // one collision per frame is enough
          }
        }
      }
      // blink while invulnerable: toggle visibility ~8 times per second
      if (this.lives > 0) this.ship.root.visible = this.invuln <= 0 || Math.floor(this.invuln * 8) % 2 === 0;
    }

    this.particles.update(dt);
    this.ship.root.updateMatrixWorld(true);
    this.exhaust.update(dt, this.ship.flames, this.lives > 0, this.ship.speed); // keeps puffing while the ship blinks
    this.distance = this.distanceToPlanetSurface();
    // G2: the run is won when the ship enters the sphere around the planet (1.5 x radius)
    if (this.distanceToPlanetCentre() < WIN_RADIUS) this.reachedPlanet = true;
  }

  explodeAsteroid(i) {
    const f = this.asteroids;
    this.particles.explode(f.pos[i], f.radius[i], f.colorOf(i));
    f.destroy(i);
  }
}

