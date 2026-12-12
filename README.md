# Space Racer

CS405 Introduction to Computer Graphics, Fall 2026, Project 2. Student number: **33731**.

A 3D space racer: fly a spaceship to the target planet, shoot the asteroids on the way, and arrive with at least one of your three lives. Built with Three.js r187 (0.187.0), `WebGPURenderer` and TSL, bundled with Vite.

**GitHub repository:** https://github.com/tahamehdidev/cs405-space-racer

## How to run

Needs Node.js and a current Chrome or Edge (WebGPU).

```
npm install && npm run dev
```

Then open the address Vite prints (normally http://localhost:5173). Other commands:

```
npm test         # 83 unit tests (node --test)
npm run build    # production build (checks that everything bundles)
```

Optional URL switches (add to the address, e.g. `http://localhost:5173/?webgl=1`):

| Switch | Effect |
|---|---|
| `?webgl=1` | force the WebGL2 backend (to check the game runs without WebGPU) |
| `?seamfix=0` | turn the planet's seam fix off, to show the mip-level seam bug (see report) |
| `?perf=1` | extra profiling line: CPU / GPU time, triangles, draw calls |
| `?aa=msaa` | 4x MSAA instead of FXAA, to compare cost |

## Controls

| Key | Action |
|---|---|
| Arrow keys or W A S D | steer up / left / down / right |
| E / Q | speed up / slow down (speed stays between 50 and 125, never zero) |
| Space | fire the laser (0.2 s between shots) |
| C | switch camera: chase / cockpit |
| B | bloom glow on / off |
| Enter | start the game (Space also starts it); during the intro: skip the fly-in |
| P | pause |
| G | God mode: free camera (mouse drag to look, W A S D move, Q / E down / up, Shift faster); G again flies back and resumes |
| R | restart without reloading the page |

The same table is shown on the start screen. The game takes 67 s (max speed) to 168 s (min speed) to reach the planet, 105 s at the start speed, plus a 4.5 s intro.

## Technique table

Where each required item is in the code and where it shows in the game.

| ID | Implemented as | File and function | Where it shows in the game |
|---|---|---|---|
| G1 | Constant forward motion, steering with smoothing, speed 50-125 on E / Q, controls on the start screen | `src/ship.js` Ship.update; `src/config.js`; `index.html` | Arrow keys / WASD, start screen table (screenshot 01) |
| G2 | Planet 600 units in radius, visible from frame 0, win sphere 1.5 x radius | `src/planet.js` Planet; `src/world.js` World.update | "YOU REACHED THE PLANET!" screen |
| G3 | 230 asteroids with per-instance scale, rotation and colour, tumbling, 45 % drifting | `src/asteroidLayout.js` generateLayout; `src/asteroids.js` AsteroidField | The asteroid field along the route |
| G4 | Laser bolts with a fire-rate limit; hit = explosion + 1 point | `src/laser.js` Laser.update; `src/particles.js` Particles.explode | Space bar; screenshot 04 |
| G5 | 3 lives, sphere-sphere test, rock destroyed, 2 s blinking invulnerability, game over | `src/world.js` World.update; `src/collision.js` spheresOverlap | Red flash, blinking ship, GAME OVER |
| G6 | Score = rocks destroyed by the laser | `src/world.js`; `src/ui.js` | HUD, win and game-over screens |
| G7 | Lives, score, distance always visible | `src/ui.js` updateHud; `index.html` #hud | Top bar |
| G8 | Start, playing, paused, God, game over, win, restart | `src/stateMachine.js`; `src/game.js` handleStateKeys / restart | All overlays (start screen: screenshot 01) |
| Collisions | Sphere-sphere and segment-sphere (ray-sphere over the bolt's path this frame); all motion = speed x dt | `src/collision.js`; `src/gameClock.js` | Fast bolts never skip a rock; same result at 30 / 60 / 144 Hz |
| T1 | UV-mapped textures on ship and asteroids; colour maps sRGB, data maps linear | `src/textures.js` shipTextures, asteroidTextures, toTexture | Ship hull panels, rock surface |
| T2 | Planet equirectangular texture with spherical mapping from the object-space position in TSL; seam handled with derivatives from a half-shifted u | `src/planet.js` sphUV, seamSafeSample | Planet texture stays fixed while it spins; screenshots 06 (fixed) and 09 (`?seamfix=0`) |
| T3 | Sky sphere (stars + nebula), centred on the camera, no depth writes | `src/sky.js` Sky; `src/textures.js` skyTexture | Background |
| T4 | Normal maps: craters on rocks, panels and rivets on the ship | `src/texgen.js` craterHeight, panelHeight, heightToNormal | Screenshot 07 |
| T5 | Mipmaps with trilinear filtering and anisotropy 8 on every texture | `src/textures.js` toTexture | Planet and rocks stay clean at distance |
| T6 | Emissive (engine glow, ship lights, city lights), roughness / metalness map (ship), alpha (laser glow, explosion flash) | `src/textures.js`; `src/ship.js`; `src/laser.js`; `src/particles.js` | Glowing engines, night side of the planet (screenshot 05), soft laser |
| S1 | Scene graph root > hull > wing > engine > ring / flame (4 levels); wings flap, rings spin, flames flicker | `src/ship.js` Ship, Ship.animate | The ship |
| S2 | Cubic Bezier cameras evaluated by our own code: (a) piecewise C1 intro fly-in ending behind the ship, (b) chase camera trailing the ship along a Bezier through its past positions, (c) chase / cockpit switch on C along a Bezier in the ship's local frame; t advances by dt / duration; rebuilt curves start with P1 = P0 + v T / 3 | `src/bezier.js`; `src/cameras.js` CameraRig (reset, computeLive, solve, startTransition) | Intro on start, chase camera, C key (screenshot 03) |
| S3 | Directional star light, PBR (`MeshStandardMaterial`), planet day / night from N.L with city lights on the night side | `src/world.js` World constructor; `src/planet.js` Planet | Screenshot 05 |
| S4 | God mode: game clock stopped (dt = 0), free camera (mouse drag, W A S D, Q / E, Shift), G flies back along a Bezier, then the game resumes | `src/cameras.js` enterGod, updateFree, beginReturn, updateReturn; `src/game.js` | G key; screenshot 08 |
| Further 1 | **Instancing**: asteroids drawn as InstancedMeshes (3 shapes x 3 levels of detail), per-instance matrix and colour, view culling and level of detail each frame | `src/asteroids.js` AsteroidField.draw | The asteroid field (also explosion fragments and exhaust puffs are instanced) |
| Further 2 | **Multi-pass post-processing**: scene pass, bloom (bright-pass + blur chain), tone mapping, FXAA | `src/post.js` Post | Glowing lasers, flames and city lights; B toggles the glow |
| Further 3 | **Particle effects**: explosions (fragments + flash) and engine exhaust trails | `src/particles.js` Particles; `src/exhaust.js` Exhaust | Screenshots 04 and 02 |
| Extra | Procedural textures and geometry (all textures painted by code; rocks with noise and real craters) | `src/texgen.js`, `src/proc.js`, `src/asteroids.js` makeRockGeometry | Everything |
| Shader | TSL: spherical mapping and seam fix (planet and sky), day / night mix | `src/planet.js`, `src/sky.js` | Planet, sky |
| Depth | near 0.5, far 40000; sky re-centred on the camera every frame | `src/config.js`; `src/sky.js` follow | No z-fighting |

Supporting code: `src/quality.js` (adaptive render resolution), `src/gameClock.js` (frame-time smoothing and stall protection), `src/input.js`, `src/ui.js`, `src/main.js` (renderer and frame loop).

## Screenshots

In `screenshots/`: 01 start screen with the controls table, 02 chase camera with HUD, 03 cockpit view, 04 laser kill (explosion, score 1), 05 planet day / night boundary with city lights, 06 planet seam fixed, 07 asteroid with craters, 08 God mode, 09 planet seam bug with `?seamfix=0`.

## Assets and licences

There are **no downloaded assets**. Every texture (ship, asteroids, planet day and night maps, sky, laser glow, explosion flash) is painted at start-up by our own code on 2D canvases (`src/texgen.js`, `src/textures.js`, `src/planet.js`), and all geometry is built in code. No models, images, fonts or sound files are used, so there are no licences to list. Libraries: Three.js 0.187.0 (MIT) and Vite (MIT).

## Reused code

- Ideas from the Week 9 race game: the `sphUV` spherical mapping with a seam-safe sampler (derivatives from a half-shifted u), 3D value noise (`makeNoise3` in `src/proc.js`), and the free-camera controls (drag to look, W A S D, Q / E, Shift).
- Three.js library code used as a dependency, not copied: `RenderPipeline`, `pass()`, `BloomNode`, `FXAANode` (add-ons shipped in the `three` package).
- Everything else was written for this project.

## AI use

- **Tool:** Claude Code (Claude Sonnet 5.5), in the Claude desktop app.
- **What I asked it to do:** read the project brief and explain it; write and test (state machine, clock, ship, asteroids, laser, particles, exhaust, post-processing, textures, planet and sky, UI, unit tests).
- **The parts the brief says I must write myself** (collision tests, the Bezier curves, the camera curves, God-mode controls, the TSL spherical mapping): `src/collision.js`, `src/bezier.js`, `src/cameras.js` (all of it) and `sphUV` / `seamSafeSample` in `src/planet.js`. The code in these files is my typing.
- The brief's note for AI-assisted code was followed: the main class is `OrionRunner405` (`src/game.js`) and the console line `ORION-405 ready` is printed at start (`src/main.js`).

## Tests and project files

`tests/` holds 83 unit tests for the pure logic (state machine, frame-time handling, route length and run time, collision maths, asteroid layout, Bezier curves and C1 continuity, camera behaviour, normal-map maths, exhaust, input, adaptive resolution). Run them with `npm test`.

```
README.md           this file
package.json        dependencies (three 0.187.0, vite) and npm scripts
package-lock.json   exact dependency versions
index.html          page, HUD and overlays
src/                game code (see the technique table)
tests/              unit tests
screenshots/        screenshots 01 to 09 (also used in the report)
report.pdf          report on the problems met and how they were solved
```
