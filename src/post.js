// Post-processing (technique #3): a multi-pass bloom. Pass 1 renders the whole scene into an
// off-screen HDR texture; the bloom node then keeps only pixels brighter than `threshold`, blurs
// them over several mip levels (down- and up-sampling passes) and adds the result back on top of the
// original image. Lasers, engine flames, exhaust puffs and the planet's city lights are drawn with
// colours above 1.0, so they glow; ordinary lit surfaces stay below the threshold and do not.
import * as THREE from 'three/webgpu';
import { pass, renderOutput, uniform } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';

const BLOOM = { strength: 0.9, radius: 0.55, threshold: 1.0 };

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.enabled = true;
    const scenePass = pass(scene, camera);                       // pass 1: the scene -> texture
    const sceneColor = scenePass.getTextureNode('output');
    this.bloomNode = bloom(sceneColor, BLOOM.strength, BLOOM.radius, BLOOM.threshold); // passes 2..n: bright-pass + blur chain
    this.bloomMix = uniform(1);                                   // 1 = glow on, 0 = glow off (key B)
    this.pipeline = new THREE.RenderPipeline(renderer);
    // final: scene + glow -> tone mapping / sRGB conversion -> FXAA.
    // Anti-aliasing: the renderer is created WITHOUT MSAA. 4x MSAA on a 16-bit HDR scene target costs a
    // lot of memory bandwidth every frame; FXAA is one cheap full-screen pass that smooths the edges.
    // FXAA needs display-referred (sRGB) input, so the output transform is done by hand before it.
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = fxaa(renderOutput(sceneColor.add(this.bloomNode.mul(this.bloomMix))));
  }
  toggle() { this.enabled = !this.enabled; this.bloomMix.value = this.enabled ? 1 : 0; return this.enabled; }
  render() { this.pipeline.render(); }
}
