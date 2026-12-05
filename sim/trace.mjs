// sim/trace.mjs — step one match and print what the bot sees and does.
import '../src/00-config.js';
import '../src/10-util.js';
import '../src/20-ballistics.js';
import '../src/30-world.js';
import '../src/40-controller.js';
import { createEngine, maskToInput } from './engine.mjs';
import { makeOpponent } from './opponents.mjs';

const WDB = globalThis.WDBGLM;
const engine = await createEngine();
const opponent = makeOpponent(process.argv[2] || 'idle', 1);
const egoSlot = Number(process.argv[3] || 0);
let s = engine.createRound(1);
const names = ['L', 'R', 'U', 'D', 'H', 'G'];
const maskName = (m) => names.filter((_, i) => m & (1 << i)).join('') || '-';

for (let t = 0; t < 200; t++) {
  const world = WDB.world.fromState(s, egoSlot);
  const egoMask = WDB.controller.decide(world);
  const oppMask = opponent.decide(WDB.world.fromState(s, 1 - egoSlot));
  const inputs = [];
  inputs[egoSlot] = maskToInput(egoMask);
  inputs[1 - egoSlot] = maskToInput(oppMask);
  const b = engine.ballOf(s);
  const d = s.discs[egoSlot];
  if (t % 2 === 0 || s.fte !== -1) {
    console.log(t, 'me', d ? `${d.x.toFixed(1)},${d.y.toFixed(1)}` : 'DEAD',
      'ball', b ? `${b.p[0].toFixed(1)},${b.p[1]},${b.lv[0].toFixed(1)},${b.lv[1].toFixed(1)}` : '-',
      'hold', d && d.swing ? JSON.stringify(d.swing) : '-',
      'a1a', d ? d.a1a : '-', 'vy', d ? d.yv.toFixed(1) : '-', 'deaths', JSON.stringify(s.discDeaths), 'mask', maskName(egoMask), 'fte', s.fte, 'scores', JSON.stringify(s.scores));
  }
  s = engine.step(s, inputs);
  if (s.fte !== -1) { console.log('END', s.fte, JSON.stringify(s.scores)); break; }
}
