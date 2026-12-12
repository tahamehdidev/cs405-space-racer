// Entry point: creates the WebGPU renderer, scene and camera, and runs the frame loop.
import * as THREE from 'three/webgpu';
import { OrionRunner405 } from './game.js';
import { Post } from './post.js';
import { AdaptiveScale } from './quality.js';
import { DtSmoother } from './gameClock.js';
import { CAM_FOV, CAM_NEAR, CAM_FAR } from './config.js';

const errEl = document.getElementById('err');
const fail = (e) => { errEl.style.display = 'block'; errEl.textContent += (e && (e.stack || e.message || e)) + '\n'; };
addEventListener('error', (e) => fail(e.error || e.message));
addEventListener('unhandledrejection', (e) => fail(e.reason));

// Pipelines (compiled shaders) are normally built the first time an object is drawn. Laser bolts and
// explosion flashes start hidden, so their first appearance would stall one frame ("a hitch"). Here we
// make everything visible once, compile, and put the visibility back.
async function warmUp(renderer, scene, camera) {
  const hidden = [];
  scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  try { await renderer.compileAsync(scene, camera); } catch (e) { console.warn('warm-up skipped:', e); }
  for (const o of hidden) o.visible = false;
}

// ?perf=1 adds a profiling line: CPU time of each step, GPU time of the render (WebGPU timestamp
// queries), triangles and draw calls. It shows WHAT gets slow when the frame rate drops.
// ?aa=msaa switches the anti-aliasing from FXAA (default, cheap) to 4x MSAA (sharper, slower) to compare.
const MSAA = new URLSearchParams(location.search).get('aa') === 'msaa';
const PERF = new URLSearchParams(location.search).get('perf') === '1';

async function start() {
  // WebGPURenderer uses WebGPU when the browser has it, otherwise WebGL2 on its own.
  // ?webgl=1 forces the WebGL2 path, to check the game also runs on a machine without WebGPU.
  const forceWebGL = new URLSearchParams(location.search).get('webgl') === '1';
  const renderer = new THREE.WebGPURenderer({ antialias: MSAA, forceWebGL, trackTimestamp: PERF });
  // Render resolution: at most 1.5x the CSS size (a 2x screen would need 4x the pixels). AdaptiveScale
  // (quality.js) lowers it further while the frame rate is low, and raises it again when there is room.
  const quality = new AdaptiveScale({ max: Math.min(devicePixelRatio, 1.5) });
  renderer.setPixelRatio(quality.scale);
  renderer.setSize(innerWidth, innerHeight);
  document.body.appendChild(renderer.domElement);
  await renderer.init(); // must finish before the first render

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x02030a);
  const camera = new THREE.PerspectiveCamera(CAM_FOV, innerWidth / innerHeight, CAM_NEAR, CAM_FAR);

  const game = new OrionRunner405(scene, camera);
  console.log('ORION-405 ready'); // required by the project brief for AI-assisted code
  await warmUp(renderer, scene, camera); // build every GPU pipeline now, not during the first laser shot
  const post = new Post(renderer, scene, camera); // bloom (key B toggles)
  game.onToggleBloom = () => post.toggle();
  window.__game = game; // handles for console inspection / browser tests
  window.__camera = camera;
  window.__renderer = renderer;
  window.__scene = scene;

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  const backend = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2 fallback';
  const perf = { cpuUpdate: 0, cpuRender: 0, worstUpdate: 0, worstRender: 0, gpu: -1, n: 0 };
  let perfEl = null;
  if (PERF) { perfEl = document.createElement('div'); perfEl.style.cssText = 'position:fixed;left:10px;bottom:34px;background:rgba(0,0,0,.6);padding:4px 9px;border-radius:4px;font:12px Consolas,monospace;color:#8f8'; document.body.appendChild(perfEl); }
  let statusClock = 0, worstMs = 0, worstShown = 0;
  let fpsFrames = 0, fpsTime = 0, fpsShown = 0;
  const timer = new THREE.Timer();
  const smoother = new DtSmoother(8);
  renderer.setAnimationLoop(() => {
    timer.update();
    const rawDt = timer.getDelta();
    fpsFrames++; fpsTime += rawDt;
    if (fpsTime >= 1) { fpsShown = fpsFrames / fpsTime; fpsFrames = 0; fpsTime = 0; } // frames counted over one second: a single long frame no longer fakes a low fps
    const m0 = performance.now();
    game.update(smoother.next(rawDt)); // smoothed frame time: even steps, same total time
    game.world.sky.follow(camera);   // the sky sphere stays centred on the camera
    game.world.asteroids.draw(camera); // level of detail + culling for the camera that renders now
    const m1 = performance.now();
    post.render();
    if (PERF) {
      const m2 = performance.now();
      perf.cpuUpdate = perf.cpuUpdate * 0.95 + (m1 - m0) * 0.05; perf.cpuRender = perf.cpuRender * 0.95 + (m2 - m1) * 0.05;
      perf.worstUpdate = Math.max(perf.worstUpdate * 0.99, m1 - m0); perf.worstRender = Math.max(perf.worstRender * 0.99, m2 - m1);
      if (++perf.n % 20 === 0) renderer.resolveTimestampsAsync('render').then(() => { perf.gpu = renderer.info.render.timestamp; }).catch(() => {});
    }
    const newScale = quality.update(rawDt);
    if (newScale !== null) renderer.setPixelRatio(newScale); // also resizes the post-processing targets
    statusClock += rawDt;
    if (rawDt < 0.5) worstMs = Math.max(worstMs, rawDt * 1000); // a frame much longer than average = a visible hitch
    if (statusClock > 0.25) { // the debug line is rewritten 4 times a second, not every frame
      statusClock = 0;
      if (perfEl) { const i = renderer.info.render; perfEl.textContent = `CPU update ${perf.cpuUpdate.toFixed(2)} ms (worst ${perf.worstUpdate.toFixed(1)}) - CPU render call ${perf.cpuRender.toFixed(2)} ms (worst ${perf.worstRender.toFixed(1)}) - GPU render ${perf.gpu >= 0 ? perf.gpu.toFixed(2) + ' ms' : 'n/a'} - ${i.triangles} tris - ${i.drawCalls} draws - rocks drawn ${game.world.asteroids.drawn}`; }
      worstShown = worstMs; worstMs = worstMs * 0.5; // slowly forget old spikes
      game.ui.setStatus(`backend: ${backend} - r${THREE.REVISION} - res ${quality.scale.toFixed(2)}x - state: ${game.machine.state} - t=${game.clock.gameTime.toFixed(2)}s - ${fpsShown.toFixed(0)} fps (worst frame ${worstShown.toFixed(0)} ms) - bloom ${post.enabled ? 'on' : 'off'} - keys: [${[...game.input.down].join(' ')}] last: ${game.input.lastKey} - speed ${game.world.ship.speed.toFixed(0)} x ${game.world.ship.position.x.toFixed(1)} y ${game.world.ship.position.y.toFixed(1)}`);
    }
  });
}

start().catch(fail);
