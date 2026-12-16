/*
 * 40-controller.js — the brain.
 *
 * It sees only the plain world object from 30-world.js and returns one input
 * mask per tick. The logic is a small receding-horizon planner: every tick it
 * simulates the ball and a handful of its own candidate movements, then does
 * whatever leads to the earliest safe catch, the best throw, or the most
 * clearance from a lethal ball.
 */
(function (root) {
  'use strict';
  const WDB = root.WDBGLM || (root.WDBGLM = {});
  const { clamp, sign, hyp } = WDB.util;
  const CFG = WDB.CFG;
  const AR = CFG.arena;
  const A = WDB.A;
  const B = WDB.ballistics;

  const DT = 1 / CFG.fps;

  /* ------------------------------------------------------------ ball sampling */

  function ballSample(pred, t) {
    const s = pred.samples;
    if (!s.length) return null;
    const i = clamp(Math.round(t / DT) - 1, 0, s.length - 1);
    return s[i];
  }

  /* --------------------------------------------------------------- catching */

  // The four jump modes, calibrated against the engine. Grappling the ground
  // while jumping adds impulse, and holding up reduces gravity, which is what
  // makes the high and super jumps high.
  const JUMP_SPECS = [
    { name: 'plain', vy: -CFG.jumpImpulse, upTicks: 1, bits: A.UP, stamina: 0 },
    { name: 'low', vy: -CFG.jumpGrapple, upTicks: 4, bits: A.UP | A.GRAP, stamina: 600 },
    { name: 'high', vy: -CFG.jumpGrapple, upTicks: 24, bits: A.UP | A.GRAP, stamina: 600 },
    { name: 'super', vy: -CFG.jumpSuper, upTicks: 4, bits: A.UP | A.HEAVY | A.GRAP, stamina: 620 }
  ];

  /**
   * Simulate one candidate plan: run `dir` until `jumpAt`, jump with `spec`,
   * then run `dir2`; return the per-tick disc positions.
   */
  function simPlan(self, dir, jumpAt, dir2, sideSign, ticks, spec) {
    let { x, y, vx, vy } = self;
    const path = [];
    let upLeft = 0;
    for (let i = 0; i < ticks; i++) {
      const d = i < jumpAt ? dir : dir2;
      const onFloor = y >= AR.floorY - CFG.discRadius - 0.08 && Math.abs(vy) < 4;
      if (d < 0) vx = clamp(vx - CFG.moveAccel * DT, -CFG.maxRunSpeed, CFG.maxRunSpeed);
      else if (d > 0) vx = clamp(vx + CFG.moveAccel * DT, -CFG.maxRunSpeed, CFG.maxRunSpeed);
      else if (onFloor) vx *= 0.9;
      if (i === jumpAt && onFloor) { vy = spec.vy; upLeft = spec.upTicks; }
      const upHeld = upLeft > 0;
      if (upHeld) upLeft--;
      vy += (upHeld ? CFG.discGravityUp : CFG.discGravity) * DT;
      x += vx * DT;
      y += vy * DT;
      if (y + CFG.discRadius >= AR.floorY) { y = AR.floorY - CFG.discRadius; vy = 0; }
      if (sideSign < 0) x = Math.min(x, AR.midX - 0.0417 - CFG.discRadius);
      else x = Math.max(x, AR.midX + 0.0417 + CFG.discRadius);
      x = clamp(x, AR.wallLeft + CFG.discRadius, AR.wallRight - CFG.discRadius);
      path.push({ t: (i + 1) * DT, x, y, vx, vy });
    }
    return path;
  }

  /** Does this plan put us in a position to grapple the ball safely? */
  function scoreCatchPlan(path, pred, attackSign) {
    let minClear = Infinity;
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      const b = ballSample(pred, p.t);
      if (!b) break;
      const centre = hyp(b.x - p.x, b.y - p.y);
      const surface = centre - CFG.ballRadius;
      minClear = Math.min(minClear, centre - CFG.ballRadius - CFG.discRadius);
      // Never let a plan touch the ball: the centre distance must stay above
      // the sum of the two radii plus a margin.
      if (centre < Math.max(3.1, CFG.ballRadius + CFG.discRadius + CFG.catchLethalMargin)) return null;
      const g = B.grappleDistances(p.x, p.y, b);
      // The ground and the side walls must not be nearer than the ball. The
      // centre barrier is a special case: the game often skips it as a grapple
      // target (its collision flags exclude players), so the ball may be a
      // little farther than the barrier and still be the one that is grabbed.
      if (surface <= CFG.grappleRange - 0.3 &&
          surface <= g.ground - 0.12 &&
          surface <= g.walls - 0.12 &&
          surface <= g.ramps - 0.12 &&
          surface <= g.barrier + 0.4) {
        const onOurSide = (AR.midX - b.x) * attackSign > -1.5;
        if (onOurSide) {
          // Prefer catching from the barrier side: then the ball is on our
          // side of the disc and the hammer throw has the right geometry.
          const barrierSide = (b.x - p.x) * attackSign < 0;
          const sideBonus = barrierSide ? 180 : -120;
          return { tick: i, t: p.t, score: 1000 - i * 8 + sideBonus - Math.max(0, 2.6 - minClear) * 300, minClear, barrierSide };
        }
      }
    }
    return null;
  }

  /**
   * Plan a catch. Returns the mask for *this* tick, or 0 when no plan works.
   * The plan is re-made every tick, so only its first action matters.
   */
  function planCatch(world) {
    const self = world.self, ball = world.ball;
    if (!self || !ball || world.ballHeldByEnemy) return 0;
    // The ball must be on our half (a little past the barrier is still fine).
    if ((AR.midX - ball.x) * world.attackSign < -2.5) return 0;
    if (self.stamina <= CFG.grappleGate + 20) return 0;

    const pred = B.predictBall(ball, 1.4);
    const sideSign = self.x < AR.midX ? -1 : 1;
    // The centre spike is a trap: the ramps beside it are closer than the
    // ball, and the engine's weak air control carries a jumping disc into the
    // ball. Wait for the ball to come off the spike.
    const atSpike = Math.abs(ball.x - AR.midX) < 4.5 && Math.abs(ball.vx) < 1.5 && Math.abs(ball.vy) < 1.5;
    if (atSpike) return 0;
    let best = null;
    for (const spec of JUMP_SPECS) {
      if (self.stamina < spec.stamina) continue;
      for (let dir = -1; dir <= 1; dir++) {
        for (let jumpAt = 0; jumpAt <= 16; jumpAt += 2) {
          for (let dir2 = -1; dir2 <= 1; dir2++) {
            const path = simPlan(self, dir, jumpAt, dir2, sideSign, 34, spec);
            const hit = scoreCatchPlan(path, pred, world.attackSign);
            if (hit && (!best || hit.score > best.score)) best = { hit, dir, jumpAt, dir2, spec };
          }
        }
      }
    }
    if (!best) return 0;

    let mask = 0;
    if (best.dir < 0) mask |= A.LEFT;
    else if (best.dir > 0) mask |= A.RIGHT;
    if (best.jumpAt === 0) mask |= best.spec.bits;
    if (best.hit.tick === 0) mask |= A.GRAP;
    return mask;
  }

  /* ---------------------------------------------------------------- throwing */

  // Throw state (kept for the hold timer; the release itself is planned).
  const throwState = { phase: 'drag', ticks: 0, jumped: false };

  function resetThrow() {
    throwState.phase = 'drag';
    throwState.ticks = 0;
    throwState.jumped = false;
  }

  /** Would letting go now send the ball where we want, without hitting us? */
  function evaluateRelease(world) {
    const self = world.self, ball = world.ball;
    const s = world.attackSign;
    const speed = hyp(ball.vx, ball.vy);
    if (speed < 3.5) return { score: -Infinity, safe: false, reason: 'slow' };
    if (ball.vx * s < 1.0) return { score: -Infinity, safe: false, reason: 'wrong way' };

    const pred = B.predictBall(ball, CFG.throwHorizon);
    let score = 0;
    let reason = 'loose';
    if (pred.scored === s) { score = 1000 - (pred.scoreT || 0) * 60; reason = 'goal'; }
    else if (pred.scored === -s) { score = -1000; reason = 'own goal'; }
    else {
      for (const q of pred.samples) {
        if ((q.x - AR.midX) * s > 2.5) { score = 300; reason = 'over'; break; }
      }
    }

    // The flight must not come back through us. We release with a jump, so
    // the ball passes under the disc; simulate that jump rather than testing
    // against the disc's current position.
    const sideSign = self.x < AR.midX ? -1 : 1;
    const path = B.simulateDisc(self, A.UP, 27, sideSign);
    let minD = Infinity;
    for (const q of pred.samples) {
      if (q.t > 0.9) break;
      const i = Math.min(path.length - 1, Math.max(0, Math.round(q.t / DT) - 1));
      const p = path[i];
      minD = Math.min(minD, hyp(q.x - p.x, q.y - p.y));
    }
    const safe = minD > CFG.ballRadius + CFG.discRadius + 0.25;
    if (!safe) { score -= 800; reason += '+risk'; }
    return { score, safe, reason, speed, scored: pred.scored, scoreT: pred.scoreT };
  }

  /**
   * The swing carries the ball around us. Predict where it will be over the
   * next half second and score a release at each of those moments, the way
   * RuleBoss does; the best future release can be worth waiting for.
   */
  function planRelease(world) {
    const self = world.self, ball = world.ball;
    const now = evaluateRelease(world);
    const rx = ball.x - self.x, ry = ball.y - self.y;
    const r = Math.hypot(rx, ry) || 1;
    const w = (rx * (ball.vy - self.vy) - ry * (ball.vx - self.vx)) / (r * r);
    const th0 = Math.atan2(ry, rx);
    let best = now.score;
    let bestT = 0;
    for (const t of [0.06, 0.12, 0.20, 0.30, 0.42, 0.55]) {
      const th = th0 + w * t;
      const mx = self.x + self.vx * t;
      const my = Math.min(AR.floorY - CFG.discRadius, self.y + self.vy * t + 0.5 * CFG.discGravity * t * t);
      const fbx = mx + r * Math.cos(th), fby = my + r * Math.sin(th);
      const fbvx = self.vx - Math.sin(th) * w * r;
      const fbvy = self.vy + Math.cos(th) * w * r;
      const v = releaseValue(fbx, fby, fbvx, fbvy, mx, my, self.vx, self.vy, world.attackSign) - 140 * t;
      if (v > best) { best = v; bestT = t; }
    }
    return { now: now.score, best, bestT, safe: now.safe };
  }

  /** Score a ball flight from a given point and velocity. */
  function releaseValue(bx, by, bvx, bvy, mx, my, mvx, mvy, s) {
    const touch = CFG.ballRadius + CFG.discRadius;
    let v = -100, crossed = false;
    for (const q of B.predictBall({ x: bx, y: by, vx: bvx, vy: bvy }, 1.5).samples) {
      if (q.t > 0) {
        const px = mx + mvx * q.t;
        const py = Math.min(AR.floorY - CFG.discRadius, my + mvy * q.t + 0.5 * CFG.discGravity * q.t * q.t);
        if (q.t < 0.9 && hyp(q.x - px, q.y - py) - touch < 0.35) return -1000;
      }
      if (q.x < AR.goalLineLeft) return s < 0 ? Math.max(v, 1000 - q.t * 100) : -1000;
      if (q.x > AR.goalLineRight) return s > 0 ? Math.max(v, 1000 - q.t * 100) : -1000;
      if ((q.x - AR.midX) * s > 2.5) { if (!crossed) { crossed = true; v = Math.max(v, 100); } }
      else if (crossed) return v - 200;
    }
    return v;
  }

  function throwMode(world) {
    const self = world.self, ball = world.ball;

    // Escape release: the ball has swung back close and is coming at us.
    // Let go and run away from it before it touches us.
    const ballDist = hyp(ball.x - self.x, ball.y - self.y);
    const closing = (ball.x - self.x) * ball.vx + (ball.y - self.y) * ball.vy < 0;
    if (ballDist < 3.2 && closing) {
      return A.UP | (ball.x > self.x ? A.LEFT : A.RIGHT);
    }

    // Take a goal only when the flight is provably safe and on target.
    const rel = evaluateRelease(world);
    const plan = planRelease(world);
    const goodNow = rel.score >= 250 && rel.safe;
    const worthWaiting = plan.best > plan.now + 40 && plan.bestT > 0;
    if (goodNow && (!worthWaiting || rel.score >= 600)) {
      // Jump clear and drift away from the ball's line.
      return A.UP | (world.attackSign > 0 ? A.LEFT : A.RIGHT);
    }

    // A future release is worth more than this one: keep swinging.
    if (goodNow && worthWaiting) return A.GRAP;

    // Out of grapple: let go rather than have the rope snap at a bad moment.
    if (self.stamina < CFG.grappleGate + 40) return A.UP;

    // Keep the ball. It is lethal, so holding it denies the opponent: anyone
    // who comes to take it has to touch it. Stand still and keep the rope
    // short — dragging it around makes it swing back into us.
    let m = A.GRAP;
    // The rope can swing the ball back at us. When it is coming, jump early
    // so the ball passes under at the apex instead of through us.
    const dist = hyp(ball.x - self.x, ball.y - self.y);
    const toward = (self.x - ball.x) * ball.vx + (self.y - ball.y) * ball.vy;
    const onFloor = self.y >= AR.floorY - CFG.discRadius - 0.1 && Math.abs(self.vy) < 4;
    if (toward > 0 && dist < 6.5 && onFloor) m |= A.UP | (world.attackSign > 0 ? A.LEFT : A.RIGHT);
    // Brake any drift toward the ball: the catch happens in the air and the
    // disc's momentum can carry it into the ball while the rope is slack.
    const dx = ball.x - self.x;
    if (Math.abs(dx) < 3.6 && dx * self.vx > 0.3) {
      if (self.vx > 0) m |= A.LEFT; else m |= A.RIGHT;
    }
    return m;
  }

  /* ----------------------------------------------------------------- defend */

  function defendX(world) {
    return world.attackSign > 0 ? 8.0 : AR.maxX - 8.0;
  }

  function defendMode(world) {
    const self = world.self;
    const tx = defendX(world);
    const dx = tx - self.x;
    let mask = 0;
    if (dx > 0.7) mask |= A.RIGHT;
    else if (dx < -0.7) mask |= A.LEFT;
    // If the ball is on our side and rolling in, the catch planner takes over
    // before this function is reached.
    return mask;
  }

  /* ------------------------------------------------------------------ dodge */

  function dodgeMode(world) {
    const self = world.self, ball = world.ball;
    const pred = B.predictBall(ball, CFG.dodgeHorizon);
    const sideSign = self.x < AR.midX ? -1 : 1;
    const cands = [0, A.LEFT, A.RIGHT, A.UP, A.UP | A.LEFT, A.UP | A.RIGHT, A.DOWN];
    let best = { mask: 0, clear: -Infinity };
    for (const mask of cands) {
      const path = B.simulateDisc(self, mask, Math.round(CFG.dodgeHorizon * CFG.fps), sideSign);
      let clear = Infinity;
      for (const p of path) {
        const b = ballSample(pred, p.t);
        if (!b) break;
        clear = Math.min(clear, hyp(b.x - p.x, b.y - p.y) - CFG.ballRadius - CFG.discRadius);
      }
      if (clear > best.clear) best = { mask, clear };
    }
    return best.mask;
  }

  /* ----------------------------------------------------------- safety veto */

  /**
   * Simulate the action we are about to take. If it would put us inside the
   * lethal radius, try a set of alternatives and take the one with the most
   * clearance. This is the last line of defence: the catch planner can be
   * wrong about the engine's air control, and a wrong catch is fatal.
   */
  function safetyVeto(world, mask) {
    const self = world.self, ball = world.ball;
    const pred = B.predictBall(ball, 0.9);
    const sideSign = self.x < AR.midX ? -1 : 1;
    const clearOf = (m) => {
      const path = B.simulateDisc(self, m, 27, sideSign);
      let clear = Infinity;
      for (const p of path) {
        const b = ballSample(pred, p.t);
        if (!b) break;
        clear = Math.min(clear, hyp(b.x - p.x, b.y - p.y) - CFG.ballRadius - CFG.discRadius);
      }
      return clear;
    };
    const current = clearOf(mask);
    if (current >= CFG.catchLethalMargin + 0.25) return mask;
    const alts = [0, A.LEFT, A.RIGHT, A.UP, A.UP | A.LEFT, A.UP | A.RIGHT, A.UP | A.GRAP, A.UP | A.HEAVY | A.GRAP];
    let best = { mask, clear: current };
    for (const m of alts) {
      const c = clearOf(m);
      if (c > best.clear + 0.05) best = { mask: m, clear: c };
    }
    return best.mask;
  }

  /* ------------------------------------------------------------------- main */

  function decide(world) {
    if (!world || !world.self || !world.ball) return 0;
    if (world.phase === 'over') return 0;
    const self = world.self;

    // A rope that is attached to something other than the ball is a mistake:
    // let go at once.
    if (self.swing && !world.holding) return 0;

    if (world.holding) return throwMode(world);
    resetThrow();

    // Survival first, but a safe catch beats a dodge.
    const pred = B.predictBall(world.ball, CFG.dodgeHorizon);
    let danger = false;
    for (const s of pred.samples) {
      if (hyp(s.x - self.x, s.y - self.y) - CFG.ballRadius - CFG.discRadius < CFG.catchLethalMargin + 0.15) {
        danger = true; break;
      }
    }

    const catchMask = planCatch(world);
    if (catchMask) return safetyVeto(world, catchMask);
    if (danger) return safetyVeto(world, dodgeMode(world));

    // Ball on our side but not catchable yet: close the gap, but never walk
    // into the lethal radius.
    const onOurSide = (AR.midX - world.ball.x) * world.attackSign > -2.5;
    const atSpike = Math.abs(world.ball.x - AR.midX) < 4.5 && Math.abs(world.ball.vx) < 1.5;
    if (onOurSide && !world.ballHeldByEnemy && !atSpike) {
      const lead = 0.25;
      const bx = world.ball.x + world.ball.vx * lead;
      const dx = bx - self.x;
      const dist = hyp(bx - self.x, world.ball.y + world.ball.vy * lead - self.y);
      let mask = 0;
      if (dist > 4.2) {
        if (dx > 0.6) mask |= A.RIGHT;
        else if (dx < -0.6) mask |= A.LEFT;
      }
      return mask;
    }

    return defendMode(world);
  }

  function planCatchDebug(world) {
    const self = world.self, ball = world.ball;
    const pred = B.predictBall(ball, 1.4);
    const sideSign = self.x < AR.midX ? -1 : 1;
    const out = [];
    for (const spec of JUMP_SPECS) {
      let best = null;
      for (let dir = -1; dir <= 1; dir++) for (let jumpAt = 0; jumpAt <= 16; jumpAt += 2) for (let dir2 = -1; dir2 <= 1; dir2++) {
        const path = simPlan(self, dir, jumpAt, dir2, sideSign, 34, spec);
        const hit = scoreCatchPlan(path, pred, world.attackSign);
        if (hit && (!best || hit.score > best.score)) best = { hit, dir, jumpAt, dir2 };
      }
      out.push({ spec: spec.name, best });
    }
    return out;
  }

  WDB.controller = { decide, planCatch, planCatchDebug, throwMode, dodgeMode, defendMode, resetThrow, evaluateRelease, planRelease };
})(typeof window !== 'undefined' ? window : globalThis);
