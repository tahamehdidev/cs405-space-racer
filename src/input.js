// Keyboard input. Tracks which keys are held and which were pressed this frame.
// Keys are stored by KeyboardEvent.code (layout independent): 'KeyW', 'ArrowLeft', 'Space', ...
// If a browser leaves `code` empty we fall back to `key` ('ArrowLeft', 'a', ...) so no key is lost.

const KEY_TO_CODE = {
  ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
  ' ': 'Space', Enter: 'Enter', Shift: 'ShiftLeft', Control: 'ControlLeft',
};
const codeOf = (e) => {
  if (e.code) return e.code;
  if (KEY_TO_CODE[e.key]) return KEY_TO_CODE[e.key];
  return e.key && e.key.length === 1 ? 'Key' + e.key.toUpperCase() : e.key;
};

export class Input {
  constructor(target = window) {
    this.down = new Set();     // currently held
    this.pressed = new Set();  // went down since the last endFrame()
    this.lastKey = '';         // most recent key event, shown on the debug line
    this.mouse = { down: false, dx: 0, dy: 0 }; // left button + movement since the last frame (God-mode look)
    target.addEventListener('keydown', (e) => {
      const code = codeOf(e);
      this.lastKey = code;
      // Stop the browser scrolling / tabbing on game keys.
      if (code.startsWith('Arrow') || code === 'Space') e.preventDefault();
      if (!e.repeat) this.pressed.add(code);
      this.down.add(code);
    }, { capture: true });
    target.addEventListener('keyup', (e) => this.down.delete(codeOf(e)), { capture: true });
    target.addEventListener('mousedown', (e) => { if (e.button === 0) this.mouse.down = true; });
    target.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.down = false; });
    target.addEventListener('mousemove', (e) => { this.mouse.dx += e.movementX || 0; this.mouse.dy += e.movementY || 0; });
    // Releasing keys when the window loses focus avoids "stuck" keys.
    target.addEventListener('blur', () => { this.down.clear(); this.mouse.down = false; });
  }

  // A key counts as down while held, and ALSO for the frame in which it was pressed even if it was
  // already released again (a very short tap can start and end between two frames).
  isDown(code) { return this.down.has(code) || this.pressed.has(code); }
  wasPressed(code) { return this.pressed.has(code); }

  // `code` may be one key or an array of alternative keys (any of them counts).
  any(code) { return Array.isArray(code) ? code.some((c) => this.isDown(c)) : this.isDown(code); }

  // Axis in [-1, 1] from two keys (or two lists of keys), e.g. axis(['ArrowLeft','KeyA'], ['ArrowRight','KeyD']).
  axis(neg, pos) { return (this.any(pos) ? 1 : 0) - (this.any(neg) ? 1 : 0); }

  // Call once at the end of every frame.
  endFrame() { this.pressed.clear(); this.mouse.dx = 0; this.mouse.dy = 0; }
}
