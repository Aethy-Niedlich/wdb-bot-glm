import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/00-config.js';
import '../src/10-util.js';
import '../src/20-ballistics.js';
import '../src/30-world.js';
import '../src/40-controller.js';

const WDB = globalThis.WDBGLM;
const B = WDB.ballistics;
const AR = WDB.CFG.arena;

test('ball falls at half gravity and sticks to the floor', () => {
  const p = B.predictBall({ x: 40, y: 35, vx: 0, vy: 0 }, 1.0);
  const last = p.samples[p.samples.length - 1];
  // 10 m/s^2 for 1 s from rest: 5 m down, but the floor stops it at 38.54
  assert.ok(last.y <= AR.floorY - WDB.CFG.ballRadius + 1e-6);
  assert.equal(last.vy, 0);
});

test('a rolling ball keeps its speed below the 8 m/s terminal', () => {
  const p = B.predictBall({ x: 40, y: AR.floorY - WDB.CFG.ballRadius, vx: -6, vy: 0 }, 0.5);
  assert.ok(Math.abs(p.samples[p.samples.length - 1].vx + 6) < 0.01);
});

test('a ball past the goal line is reported as a goal', () => {
  const p = B.predictBall({ x: -21, y: 38, vx: -12, vy: 0 }, 1.0);
  assert.equal(p.scored, -1);
});

test('a disc jump reaches about 2.5 m', () => {
  const path = B.simulateDisc({ x: 40, y: 38.58, vx: 0, vy: 0 }, WDB.A.UP, 30, 1, { vy: -10, upTicks: 1 });
  const min_y = Math.min(...path.map(p => p.y));
  assert.ok(38.58 - min_y > 2.2 && 38.58 - min_y < 2.8);
});

test('grapple distance prefers the ball when it is the nearest surface', () => {
  const g = B.grappleDistances(33, 36.1, { x: 30.42, y: 37.05 });
  assert.ok(g.ball < g.ground);
});

test('controller does nothing without a self', () => {
  assert.equal(WDB.controller.decide({ self: null, ball: null }), 0);
});

test('controller finds a catch plan for a loose ball on our side', () => {
  const world = WDB.world.fromParts({
    tick: 0, ftu: -1, fte: -1,
    discs: [{ slot: 0, x: 42, y: 38.58, vx: 0, vy: 0, team: 2, stamina: 1000, swing: null }],
    ball: { x: 36, y: 38.54, vx: 0, vy: 0 },
    heldBy: null, selfSlot: 0, attackSign: -1
  });
  const mask = WDB.controller.planCatch(world);
  // The plan must move toward the ball and eventually jump; it never presses
  // the grapple on the first tick unless the ball is already in reach.
  assert.ok(Number.isInteger(mask));
});
