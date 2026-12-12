// DOM overlays and HUD. Shows the overlay that belongs to the current game state (spec G8)
// and keeps the always-visible HUD (spec G7) up to date.
import { State } from './stateMachine.js';

const $ = (id) => document.getElementById(id);

const OVERLAY_FOR_STATE = {
  [State.START]: 'ov-start',
  [State.PAUSED]: 'ov-paused',
  [State.GAMEOVER]: 'ov-gameover',
  [State.WIN]: 'ov-win',
};
const ALL_OVERLAYS = ['ov-start', 'ov-paused', 'ov-gameover', 'ov-win'];

export class UI {
  shown = {}; // last text written per element id

  showState(state, stats) {
    for (const id of ALL_OVERLAYS) $(id).classList.remove('show');
    const id = OVERLAY_FOR_STATE[state];
    if (id) $(id).classList.add('show');
    $('god-banner').classList.toggle('show', state === State.GOD || state === State.GODRETURN);
    $('god-text').textContent = state === State.GODRETURN
      ? 'Flying back to the game camera...'
      : 'GOD MODE \u2014 game frozen \u00b7 drag mouse to look \u00b7 W A S D move \u00b7 Q / E down / up \u00b7 Shift faster \u00b7 G to return';
    $('go-score').textContent = stats.score;
    $('win-score').textContent = stats.score;
  }

  // Writing to the DOM every frame makes the browser re-layout; only write when a value changed.
  updateHud({ lives, score, distance }) {
    this.setText('hud-lives', lives);
    this.setText('hud-score', score);
    this.setText('hud-dist', Math.max(0, Math.round(distance)) + ' km');
  }

  setText(id, value) {
    const text = String(value);
    if (this.shown[id] !== text) { this.shown[id] = text; $(id).textContent = text; }
  }

  // brief red flash over the whole screen when an asteroid hits the ship (spec G5 feedback)
  flashHit() {
    const el = $('hit-flash');
    el.classList.remove('go'); void el.offsetWidth; // restart the CSS animation
    el.classList.add('go');
  }

  setStatus(text) { this.setText('status', text); }
}
