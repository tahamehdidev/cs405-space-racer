// Adaptive resolution: keeps the frame rate steady on weaker GPUs.
// The cost of a frame is mostly per pixel (scene pass + bloom passes + glowing exhaust overdraw).
// If the measured frame rate stays low, the render resolution (pixel ratio) is lowered a little; if
// it is comfortably high for a few seconds, it is raised again, never above `max`.
// Pure logic with no DOM or Three.js, so it can be unit-tested.
export class AdaptiveScale {
  constructor({ max, min = 0.6, lowFps = 48, highFps = 57, window = 1, upWindows = 4, downStep = 0.15, upStep = 0.1 } = {}) {
    Object.assign(this, { max, min, lowFps, highFps, window, upWindows, downStep, upStep });
    this.scale = max;
    this.frames = 0; this.time = 0; this.good = 0; this.cooldown = 1; // seconds to ignore after a change (resize itself costs a frame)
  }

  // Call once per frame with the real frame time in seconds. Returns the new scale when it changed, else null.
  update(dt) {
    if (dt > 0.5) { this.frames = 0; this.time = 0; return null; } // tab was hidden / debugger pause: not a real measurement
    if (this.cooldown > 0) { this.cooldown -= dt; return null; }
    this.frames++; this.time += dt;
    if (this.time < this.window) return null;
    const fps = this.frames / this.time;
    this.frames = 0; this.time = 0;
    if (fps < this.lowFps && this.scale > this.min) {
      this.good = 0; this.cooldown = 1;
      this.scale = Math.max(this.min, this.scale - this.downStep);
      return this.scale;
    }
    if (fps > this.highFps && this.scale < this.max) {
      if (++this.good >= this.upWindows) {
        this.good = 0; this.cooldown = 1;
        this.scale = Math.min(this.max, this.scale + this.upStep);
        return this.scale;
      }
    } else this.good = 0;
    return null;
  }
}
