// Game state machine (spec G8): start, playing, paused (P), god (G), gameover, win; restart with R.
// Pure logic, no Three.js and no DOM, so it can be unit-tested with `npm test`.

export const State = Object.freeze({
  START: 'start',
  PLAYING: 'playing',
  PAUSED: 'paused',
  GOD: 'god',
  GODRETURN: 'godreturn', // the camera is flying back to the game camera along a Bezier curve (game still frozen)
  GAMEOVER: 'gameover',
  WIN: 'win',
});

// Only in PLAYING does the game world advance. In every other state the game
// clock hands out dt = 0 (spec S4: "pause by stopping the game clock, not the render loop").
const runsGame = (s) => s === State.PLAYING;

// Allowed transitions per action ('done' comes from the camera, the rest from the player). Anything not listed is ignored.
const TRANSITIONS = {
  [State.START]:    { confirm: State.PLAYING },
  [State.PLAYING]:  { pause: State.PAUSED, god: State.GOD, lose: State.GAMEOVER, win: State.WIN },
  [State.PAUSED]:   { pause: State.PLAYING },
  [State.GOD]:      { god: State.GODRETURN },
  [State.GODRETURN]: { done: State.PLAYING },     // 'done' is sent by the camera when it has arrived
  [State.GAMEOVER]: {},
  [State.WIN]:      {},
};

export class StateMachine {
  constructor(onChange = () => {}) {
    this.state = State.START;
    this.onChange = onChange; // (newState, oldState, action) => void
  }

  // Apply an action ('confirm' | 'pause' | 'god' | 'lose' | 'win' | 'restart').
  // Returns true if the state changed.
  dispatch(action) {
    const old = this.state;
    let next;
    if (action === 'restart') {
      // R works from every state except the start screen, and goes straight back into play.
      next = old === State.START ? undefined : State.PLAYING;
    } else {
      next = TRANSITIONS[old][action];
    }
    if (next === undefined) return false;
    this.state = next;
    this.onChange(next, old, action);
    return true;
  }

  get running() { return runsGame(this.state); }
}
