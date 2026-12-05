/*
 * 30-world.js — one game state shape for both the simulator and the live page.
 *
 * The controller never touches a bonk state or a Box2D body: it only sees the
 * plain object built here, so the exact same brain runs in Node (against the
 * real engine) and in the browser (against the live game).
 */
(function (root) {
  'use strict';
  const WDB = root.WDBGLM || (root.WDBGLM = {});
  const CFG = WDB.CFG;
  const AR = CFG.arena;

  const BALL_BODY_NAME = 'DeathBall';

  function discView(d, i) {
    if (!d) return null;
    return {
      slot: i,
      x: d.x, y: d.y, vx: d.xv, vy: d.yv,
      team: d.team,
      stamina: d.a1a == null ? CFG.staminaMax : d.a1a,
      swing: d.swing || null,
      heavy: !!d.heavy
    };
  }

  /** Build the world from a real engine state (simulator). */
  function fromState(state, egoSlot) {
    const discs = (state.discs || []).map(discView);
    const bodies = (state.physics && state.physics.bodies) || [];
    let ballIdx = -1;
    let ballBody = null;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b && b.s && b.s.n === BALL_BODY_NAME) { ballIdx = i; ballBody = b; break; }
    }
    const ball = ballBody ? { x: ballBody.p[0], y: ballBody.p[1], vx: ballBody.lv[0], vy: ballBody.lv[1] } : null;

    let heldBy = null;
    if (ballIdx >= 0) {
      for (const d of discs) {
        if (d && d.swing && d.swing.b === ballIdx) { heldBy = d.slot; break; }
      }
    }

    const self = discs[egoSlot] || null;
    const team = self ? self.team : 2;
    const attackSign = CFG.attackSignForTeam[team] || 1;

    return make({
      tick: state.rl || 0,
      ftu: state.ftu,
      fte: state.fte,
      discs, ball, heldBy, selfSlot: egoSlot,
      stamina: self ? self.stamina : CFG.staminaMax,
      attackSign
    });
  }

  /** Build the world from normalized parts (live page adapter). */
  function fromParts(p) {
    return make(p);
  }

  function make(p) {
    const self = p.discs[p.selfSlot] || null;
    const attackSign = p.attackSign || (self ? (CFG.attackSignForTeam[self.team] || 1) : 1);
    const phase = p.fte != null && p.fte >= 0 ? 'over'
      : (p.ftu != null && p.ftu > -1) ? 'countdown'
      : (p.countdown ? 'countdown' : 'play');

    return {
      tick: p.tick || 0,
      ftu: p.ftu,
      fte: p.fte,
      phase,
      self,
      selfSlot: p.selfSlot,
      discs: p.discs,
      ball: p.ball,
      heldBy: p.heldBy == null ? null : p.heldBy,
      holding: p.heldBy != null && p.heldBy === p.selfSlot,
      ballHeldByEnemy: p.heldBy != null && p.heldBy !== p.selfSlot,
      attackSign,
      ownGoalX: attackSign > 0 ? AR.goalLineLeft : AR.goalLineRight,
      attackGoalX: attackSign > 0 ? AR.goalLineRight : AR.goalLineLeft,
      arena: AR
    };
  }

  /** The nearest opponent to a point, or null. */
  function nearestOpponent(world, x, y) {
    let best = null, bd = Infinity;
    for (const d of world.discs) {
      if (!d || d.slot === world.selfSlot) continue;
      if (world.self && d.team === world.self.team) continue;
      const dd = Math.hypot(d.x - x, d.y - y);
      if (dd < bd) { bd = dd; best = d; }
    }
    return best ? { disc: best, dist: bd } : null;
  }

  WDB.world = { fromState, fromParts, make, nearestOpponent, BALL_BODY_NAME };
})(typeof window !== 'undefined' ? window : globalThis);
