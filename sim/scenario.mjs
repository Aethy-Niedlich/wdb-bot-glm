// sim/scenario.mjs — place the bot in a situation and watch it react.
import '../src/00-config.js';
import '../src/10-util.js';
import '../src/20-ballistics.js';
import '../src/30-world.js';
import '../src/40-controller.js';
import { createEngine, maskToInput } from './engine.mjs';

const WDB = globalThis.WDBGLM;
const engine = await createEngine();
const kind = process.argv[2] || 'shot';
const egoSlot = 0;
let s = engine.createRound(7);
const ball = engine.ballOf(s);

if (kind === 'shot') {
  // a shot rolling into our half (team 2 defends the right goal)
  s.discs[egoSlot].x = 45; s.discs[egoSlot].y = 38.5;
  s.discs[1].x = 20; s.discs[1].y = 38.5;
  ball.p = [34, 38.54]; ball.lv = [12, 0];
} else if (kind === 'lob') {
  s.discs[egoSlot].x = 45; s.discs[egoSlot].y = 38.5;
  s.discs[1].x = 20; s.discs[1].y = 38.5;
  ball.p = [36, 30]; ball.lv = [8, 0];
}

for (let t = 0; t < 120; t++) {
  const world = WDB.world.fromState(s, egoSlot);
  const mask = WDB.controller.decide(world);
  if (t >= 20 && t <= 30 && world.holding) console.log('   rel', JSON.stringify(WDB.controller.evaluateRelease(world)), 'holding', world.holding, 'selfvx', world.self.vx.toFixed(1));
  const b = engine.ballOf(s);
  const d = s.discs[egoSlot];
  if (t % 2 === 0) {
    console.log(t, 'me', d ? `${d.x.toFixed(1)},${d.y.toFixed(1)},${d.xv.toFixed(1)},${d.yv.toFixed(1)}` : 'DEAD',
      'ball', `${b.p[0].toFixed(1)},${b.p[1].toFixed(1)},${b.lv[0].toFixed(1)}`,
      'hold', d && d.swing ? `b${d.swing.b}` : '-', 'mask', mask.toString(2), 'fte', s.fte);
  }
  const inputs = [];
  inputs[egoSlot] = maskToInput(mask);
  inputs[1 - egoSlot] = maskToInput(0);
  s = engine.step(s, inputs);
  if (s.fte !== -1) { console.log('END', s.fte, JSON.stringify(s.scores)); break; }
}
