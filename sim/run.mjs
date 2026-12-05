// sim/run.mjs — run matches on the real engine and report what happened.
//
//   node sim/run.mjs --matches 20 --opponent chaser --verbose
import '../src/00-config.js';
import '../src/10-util.js';
import '../src/20-ballistics.js';
import '../src/30-world.js';
import '../src/40-controller.js';
import { createEngine, maskToInput } from './engine.mjs';
import { makeOpponent } from './opponents.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : dflt;
};
const MATCHES = Number(opt('matches', 10));
const OPPONENT = opt('opponent', 'chaser');
const MAX_TICKS = Number(opt('ticks', 60 * 30));
const VERBOSE = args.includes('--verbose');
const SEED = Number(opt('seed', 1));

const WDB = globalThis.WDBGLM;
const engine = await createEngine();
const opponent = makeOpponent(OPPONENT, SEED);

function runOne(matchIdx) {
  const egoSlot = matchIdx % 2;              // alternate sides
  const players = egoSlot === 0
    ? [{ id: 0, team: 2 }, { id: 1, team: 3 }]
    : [{ id: 0, team: 2 }, { id: 1, team: 3 }];
  let s = engine.createRound(SEED + matchIdx, players);

  const stats = { catches: 0, throws: 0, deaths: 0, ticks: 0, goalsFor: 0, goalsAgainst: 0 };
  let wasHolding = false;
  let prevScores = JSON.stringify(s.scores || []);
  let result = 'timeout';
  let reason = 'timeout';

  for (let t = 0; t < MAX_TICKS; t++) {
    if (!s || !s.discs) { result = 'loss'; reason = 'state gone'; break; }
    if (s.fte === 0) { result = 'loss'; reason = 'round over'; break; }

    const world = WDB.world.fromState(s, egoSlot);
    const egoMask = WDB.controller.decide(world);
    const oppWorld = WDB.world.fromState(s, 1 - egoSlot);
    const oppMask = opponent.decide(oppWorld);
    const inputs = [];
    inputs[egoSlot] = maskToInput(egoMask);
    inputs[1 - egoSlot] = maskToInput(oppMask);

    const prevFte = s.fte;
    const prevDiscs = s.discs ? s.discs.slice() : [];
    s = engine.step(s, inputs);
    stats.ticks = t + 1;

    const nowHolding = !!(s.discs && s.discs[egoSlot] && s.discs[egoSlot].swing);
    if (nowHolding && !wasHolding) stats.catches++;
    if (!nowHolding && wasHolding) stats.throws++;
    wasHolding = nowHolding;

    const scores = JSON.stringify(s.scores || []);
    if (scores !== prevScores) {
      const before = JSON.parse(prevScores), after = JSON.parse(scores);
      const egoTeam = egoSlot === 0 ? 2 : 3;
      const oppTeam = 5 - egoTeam;
      if ((after[egoTeam] || 0) > (before[egoTeam] || 0)) { stats.goalsFor++; result = 'win'; reason = 'goal'; }
      if ((after[oppTeam] || 0) > (before[oppTeam] || 0)) { stats.goalsAgainst++; result = 'loss'; reason = 'goal'; }
      prevScores = scores;
      break;
    }

    if (s.discs && !s.discs[egoSlot]) { stats.deaths++; result = 'loss'; reason = 'death'; break; }
    if (prevFte === -1 && s.fte > 0) { result = 'unknown'; reason = 'round end'; break; }
  }

  if (VERBOSE) {
    console.log(`match ${matchIdx} slot ${egoSlot}: ${result} (${reason}) ` +
      `ticks ${stats.ticks} catches ${stats.catches} throws ${stats.throws} ` +
      `goals ${stats.goalsFor}-${stats.goalsAgainst} deaths ${stats.deaths}`);
  }
  return { result, reason, ...stats };
}

const results = [];
const t0 = Date.now();
for (let i = 0; i < MATCHES; i++) results.push(runOne(i));
const ms = Date.now() - t0;

const wins = results.filter(r => r.result === 'win').length;
const losses = results.filter(r => r.result === 'loss').length;
const timeouts = results.filter(r => r.result === 'timeout').length;
const sum = (k) => results.reduce((a, r) => a + r[k], 0);

console.log(`\nopponent=${OPPONENT} matches=${MATCHES} seed=${SEED} (${ms} ms, ${(ms / MATCHES).toFixed(0)} ms/match)`);
console.log(`  record: ${wins}W ${losses}L ${timeouts}T  (win rate ${(100 * wins / MATCHES).toFixed(1)}%)`);
console.log(`  goals for ${sum('goalsFor')} / against ${sum('goalsAgainst')} | deaths ${sum('deaths')}`);
console.log(`  catches ${sum('catches')} | throws ${sum('throws')} | avg ticks ${(sum('ticks') / MATCHES).toFixed(0)}`);
const reasons = {};
for (const r of results) reasons[r.reason] = (reasons[r.reason] || 0) + 1;
console.log('  reasons:', JSON.stringify(reasons));
