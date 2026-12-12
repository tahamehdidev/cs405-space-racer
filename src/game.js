// Game: owns the state machine, clock, input, camera rig and UI, and runs one update per frame.
import { StateMachine, State } from './stateMachine.js';
import { GameClock } from './gameClock.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { World } from './world.js';
import { CameraRig } from './cameras.js';

// Main game class. Named OrionRunner405 as the project brief asks of code produced with AI tools.
export class OrionRunner405 {
  constructor(scene, camera) {
    this.input = new Input();
    this.clock = new GameClock();
    this.ui = new UI();
    this.world = new World(scene);
    this.rig = new CameraRig(camera, this.world.ship);
    this.world.onHit = () => this.ui.flashHit();
    this.lastDt = 0;
    this.machine = new StateMachine((now) => this.onStateChange(now));
    this.ui.showState(this.machine.state, this.world);
  }

  onStateChange(state) {
    this.ui.showState(state, this.world);
    if (state === State.GOD) this.rig.enterGod();              // detach the free camera
    if (state === State.GODRETURN) this.rig.beginReturn();     // start the Bezier flight back
  }

  // Restart without reloading the page (spec G8): reset the world, the game clock and the cameras.
  restart() {
    this.world.reset();
    this.clock.reset();
    this.rig.reset(); // plays the intro fly-in again
  }

  // Keyboard -> state machine actions. Runs every frame, even when the game is frozen.
  handleStateKeys() {
    const k = this.input;
    const wasPlaying = this.machine.state === State.PLAYING; // before this frame's key presses
    if (k.wasPressed('Enter') || k.wasPressed('Space')) this.machine.dispatch('confirm');
    if (k.wasPressed('KeyB') && this.onToggleBloom) this.onToggleBloom(); // post-processing on / off
    if (k.wasPressed('KeyP')) this.machine.dispatch('pause');
    if (k.wasPressed('KeyG')) this.machine.dispatch('god');
    if (k.wasPressed('KeyR')) {
      if (this.machine.dispatch('restart')) this.restart();
    }
    if (wasPlaying && this.machine.state === State.PLAYING) {
      if (k.wasPressed('KeyC')) this.rig.toggleView();         // chase <-> cockpit (Bezier transition)
      if (k.wasPressed('Enter')) this.rig.skipIntro();
    }
  }

  // rawDt: real seconds since the previous frame.
  update(rawDt) {
    this.handleStateKeys();

    // Game dt is 0 unless we are playing, so pause / God mode freeze everything
    // (asteroids, lasers, timers, score) while rendering carries on.
    const dt = this.clock.tick(rawDt, this.machine.running);
    this.lastDt = dt;
    // Asteroids cannot hurt the ship until the intro camera has swung in behind it.
    this.world.shielded = !this.rig.settled;
    this.world.update(dt, this.input);

    // End conditions are reported by the world.
    if (this.machine.running) {
      if (this.world.lives <= 0) this.machine.dispatch('lose');
      else if (this.world.reachedPlanet) this.machine.dispatch('win');
    }

    this.ui.updateHud(this.world);
    this.updateCamera();
    this.input.endFrame();
    return dt;
  }

  // One camera per frame: the free camera (God mode, real time), the Bezier flight back (real time),
  // or the game camera (game time: frozen in pause / menus).
  updateCamera() {
    const real = this.clock.realDt;
    if (this.machine.state === State.GOD) this.rig.updateFree(real, this.input);
    else if (this.machine.state === State.GODRETURN) {
      if (this.rig.updateReturn(real)) this.machine.dispatch('done'); // arrived: the game resumes
    } else this.rig.updateGame(this.lastDt);
  }
}

