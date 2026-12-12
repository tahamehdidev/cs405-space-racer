// Game clock. Turns the real frame time into the dt the game uses.
//  - real dt is clamped so a hidden tab / breakpoint does not teleport the ship;
//  - game dt is 0 whenever the game is not running (pause, god mode, menus),
//    while the render loop keeps going. Everything moves by speed * dt (spec Section 2).
// Pure logic: no Three.js here, so it is unit-testable.

export const MAX_DT = 0.1; // seconds; 10 fps floor

export class GameClock {
  constructor() {
    this.gameTime = 0; // seconds of un-paused play since the last restart
    this.realDt = 0;
  }

  // rawDt: seconds since the previous frame; running: should game time advance?
  // Returns the dt to give to the game update.
  tick(rawDt, running) {
    this.realDt = Math.min(Math.max(rawDt, 0), MAX_DT);
    const dt = running ? this.realDt : 0;
    this.gameTime += dt;
    return dt;
  }

  reset() { this.gameTime = 0; this.realDt = 0; }
}

// Frame-time smoothing and stall protection.
// 1) Frame times are never perfectly even (5.0 ms, 5.9 ms, 4.7 ms ...). If every frame moves the world by
//    exactly its own measured dt, the picture advances unevenly and looks like micro-stutter although the
//    average frame rate is high. Averaging the last few frame times gives every frame nearly the same step.
// 2) Sometimes the whole browser stalls for ~100 ms (another program, the GPU process, the compositor: it
//    also happens on an empty page with no game). Moving the world by 100 ms at once would make the ship
//    lurch forward. A frame longer than 2x the recent median is treated as a stall: the world only
//    advances by 2x the median for it (the stalled time is simply lost, nothing is paid back later).
// A real pause (hidden tab, > 0.25 s) clears the history and advances nothing.
export class DtSmoother {
  constructor(size = 8) { this.size = size; this.history = []; }
  next(rawDt) {
    if (!(rawDt > 0)) return 0;
    if (rawDt > 0.25) { this.history.length = 0; return 0; }
    let dt = rawDt;
    if (this.history.length >= 3) {
      const sorted = [...this.history].sort((a, b) => a - b);
      dt = Math.min(rawDt, 2 * sorted[sorted.length >> 1]); // stall protection
    } else dt = Math.min(rawDt, MAX_DT);
    this.history.push(dt);
    if (this.history.length > this.size) this.history.shift();
    return this.history.reduce((s, x) => s + x, 0) / this.history.length;
  }
}
