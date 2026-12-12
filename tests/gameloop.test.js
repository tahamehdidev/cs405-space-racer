// State machine (G8) and game clock / frame-time handling. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { StateMachine, State } from '../src/stateMachine.js';
import { GameClock, MAX_DT, DtSmoother } from '../src/gameClock.js';

test('starts on the start screen and not running', () => {
  const m = new StateMachine();
  assert.equal(m.state, State.START);
  assert.equal(m.running, false);
});

test('confirm starts play; only from the start screen', () => {
  const m = new StateMachine();
  assert.ok(m.dispatch('confirm'));
  assert.equal(m.state, State.PLAYING);
  assert.equal(m.dispatch('confirm'), false);
});

test('P toggles playing <-> paused, ignored elsewhere', () => {
  const m = new StateMachine();
  assert.equal(m.dispatch('pause'), false); // not on start screen
  m.dispatch('confirm');
  m.dispatch('pause'); assert.equal(m.state, State.PAUSED);
  m.dispatch('pause'); assert.equal(m.state, State.PLAYING);
});

test('G enters god mode; G again flies back (godreturn) and the game resumes only when the camera is done', () => {
  const m = new StateMachine();
  m.dispatch('confirm');
  m.dispatch('god'); assert.equal(m.state, State.GOD);
  assert.equal(m.dispatch('pause'), false);
  assert.equal(m.state, State.GOD);
  m.dispatch('god'); assert.equal(m.state, State.GODRETURN);
  assert.equal(m.running, false, 'game stays frozen while the camera flies back');
  assert.equal(m.dispatch('pause'), false); assert.equal(m.dispatch('god'), false);
  m.dispatch('done'); assert.equal(m.state, State.PLAYING);
  assert.equal(m.running, true);
});

test('G ignored while paused', () => {
  const m = new StateMachine();
  m.dispatch('confirm'); m.dispatch('pause');
  assert.equal(m.dispatch('god'), false);
  assert.equal(m.state, State.PAUSED);
});

test('lose -> gameover, win -> win, only from playing', () => {
  let m = new StateMachine(); m.dispatch('confirm');
  m.dispatch('lose'); assert.equal(m.state, State.GAMEOVER);
  m = new StateMachine(); m.dispatch('confirm');
  m.dispatch('win'); assert.equal(m.state, State.WIN);
  m = new StateMachine(); m.dispatch('confirm'); m.dispatch('pause');
  assert.equal(m.dispatch('lose'), false); // cannot die while paused
});

test('restart works from paused, god, gameover and win, not from start', () => {
  const m = new StateMachine();
  assert.equal(m.dispatch('restart'), false);
  for (const setup of [['pause'], ['god'], ['lose'], ['win']]) {
    const mm = new StateMachine(); mm.dispatch('confirm');
    mm.dispatch(setup[0]);
    assert.ok(mm.dispatch('restart'), 'restart after ' + setup[0]);
    assert.equal(mm.state, State.PLAYING);
  }
});

test('only PLAYING runs the game', () => {
  const m = new StateMachine();
  const seen = [];
  for (const a of ['confirm', 'pause', 'pause', 'god', 'god', 'done', 'lose']) { m.dispatch(a); seen.push([m.state, m.running]); }
  for (const [s, r] of seen) assert.equal(r, s === State.PLAYING, s);
});

test('onChange callback receives new, old and action', () => {
  const calls = [];
  const m = new StateMachine((n, o, a) => calls.push([n, o, a]));
  m.dispatch('confirm'); m.dispatch('bogus');
  assert.deepEqual(calls, [[State.PLAYING, State.START, 'confirm']]);
});

test('clock: dt is 0 while not running, game time frozen', () => {
  const c = new GameClock();
  assert.equal(c.tick(0.016, true), 0.016);
  assert.equal(c.tick(0.016, false), 0);
  assert.ok(Math.abs(c.gameTime - 0.016) < 1e-12);
});

test('clock: dt is clamped to MAX_DT and never negative', () => {
  const c = new GameClock();
  assert.equal(c.tick(5, true), MAX_DT);
  assert.equal(c.tick(-1, true), 0);
});

test('clock reset', () => {
  const c = new GameClock(); c.tick(0.05, true); c.reset();
  assert.equal(c.gameTime, 0);
});

test('frame-rate independence: speed*dt gives same distance at 60 and 144 Hz', () => {
  const run = (hz) => {
    const c = new GameClock(); let x = 0;
    for (let i = 0; i < hz * 10; i++) x += 50 * c.tick(1 / hz, true);
    return x;
  };
  assert.ok(Math.abs(run(60) - run(144)) < 1e-6);
  assert.ok(Math.abs(run(60) - 500) < 1e-6);
});

test('DtSmoother: uneven frame times give nearly even steps, total time stays right', () => {
  const s = new DtSmoother(8);
  let seed = 3; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const raw = Array.from({ length: 400 }, () => 0.0045 + rnd() * 0.0025);   // 4.5 - 7 ms
  const out = raw.map((x) => s.next(x));
  const spread = (a) => { const b = a.slice(20), m = b.reduce((x, y) => x + y, 0) / b.length; return Math.sqrt(b.reduce((x, y) => x + (y - m) ** 2, 0) / b.length); }; // standard deviation
  assert.ok(spread(out) < spread(raw) * 0.5, 'smoothed steps vary less than half as much');
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  assert.ok(Math.abs(sum(out) - sum(raw)) < 0.02, 'total simulated time within 20 ms of real time');
});
test('DtSmoother: a hidden-tab gap advances nothing and is not paid back later', () => {
  const s = new DtSmoother(8);
  for (let i = 0; i < 10; i++) s.next(0.005);
  assert.equal(s.next(5), 0);
  assert.ok(Math.abs(s.next(0.005) - 0.005) < 1e-12);
});
test('DtSmoother: a single 100 ms stall among 5 ms frames does not make the world lurch', () => {
  const s = new DtSmoother(8);
  for (let i = 0; i < 20; i++) s.next(0.005);
  const stall = s.next(0.1);
  assert.ok(stall < 0.0075, 'the stalled frame advances ~1x-2x a normal step, got ' + stall);
  let worst = 0; for (let i = 0; i < 20; i++) worst = Math.max(worst, s.next(0.005));
  assert.ok(worst < 0.0075, 'and nothing is paid back afterwards');
});
