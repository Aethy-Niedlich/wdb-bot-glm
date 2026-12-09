/*
 * 20-ballistics.js — forward models for the two things the bot must predict:
 * the ball (where it will be, whether it will score) and itself (where a jump
 * or a run will carry it). Both are calibrated against the real engine.
 */
(function (root) {
  'use strict';
  const WDB = root.WDBGLM || (root.WDBGLM = {});
  const { clamp, sign, hyp } = WDB.util;
  const CFG = WDB.CFG;
  const AR = CFG.arena;

  const DT = 1 / CFG.fps;

  /* ------------------------------------------------------------------ ball */

  /**
   * Step the ball forward one tick with the measured behaviour:
   *  - gravity is 10 m/s^2 (half the disc gravity),
   *  - the floor is sticky: no bounce, and a rolling ball settles at 8 m/s,
   *  - the side walls are sticky and only exist above the goal mouth,
   *  - the centre barrier does not touch the ball at all.
   */
  function stepBall(b) {
    const R = CFG.ballRadius;
    let { x, y, vx, vy } = b;
    vy += CFG.ballGravity * DT;
    x += vx * DT;
    y += vy * DT;

    if (y + R >= AR.floorY) {              // landed / rolling
      y = AR.floorY - R;
      vy = 0;
      if (Math.abs(vx) > CFG.maxRunSpeed) vx = sign(vx) * Math.max(CFG.maxRunSpeed, Math.abs(vx) - 1.2);
    }

    // Side walls exist only above the goal mouth. Below it the ball is free
    // to roll into the pocket.
    if (y < AR.goalMouthTopY) {
      if (x - R < AR.wallLeft) { x = AR.wallLeft + R; vx = 0; }
      if (x + R > AR.wallRight) { x = AR.wallRight - R; vx = 0; }
    } else {
      if (x - R < AR.pocketWallLeft) { x = AR.pocketWallLeft + R; vx = 0; }
      if (x + R > AR.pocketWallRight) { x = AR.pocketWallRight - R; vx = 0; }
    }

    let scored = 0;                         // 0 none, +1 right goal, -1 left goal
    if (x < AR.goalLineLeft) scored = -1;
    else if (x > AR.goalLineRight) scored = 1;

    return { x, y, vx, vy, scored };
  }

  /** Predict the ball for `seconds`; returns one sample per tick plus a flag. */
  function predictBall(ball, seconds) {
    const n = Math.max(1, Math.round(seconds * CFG.fps));
    const out = new Array(n);
    let b = { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy };
    let scored = 0;
    let scoreT = -1;
    for (let i = 0; i < n; i++) {
      b = stepBall(b);
      if (b.scored && !scored) { scored = b.scored; scoreT = (i + 1) * DT; }
      out[i] = { t: (i + 1) * DT, x: b.x, y: b.y, vx: b.vx, vy: b.vy, scored };
    }
    return { samples: out, scored, scoreT };
  }

  /* ------------------------------------------------------------------ self */

  /** Is the disc standing on the floor? */
  function grounded(d) {
    return d.y >= AR.floorY - CFG.discRadius - 0.08 && Math.abs(d.vy) < 4;
  }

  /**
   * Simulate the disc under a fixed input mask for `ticks` ticks.
   * Used only for planning; the real engine does the actual movement.
   */
  function simulateDisc(self, mask, ticks, sideSign, jumpSpec) {
    const A = WDB.A;
    let { x, y, vx, vy } = self;
    const path = [];
    let upLeft = jumpSpec ? jumpSpec.upTicks : Infinity;
    for (let i = 0; i < ticks; i++) {
      const onFloor = y >= AR.floorY - CFG.discRadius - 0.08 && Math.abs(vy) < 4;
      let ax = 0;
      if (mask & A.LEFT) ax -= CFG.moveAccel;
      if (mask & A.RIGHT) ax += CFG.moveAccel;
      if (ax !== 0) vx = clamp(vx + ax * DT, -CFG.maxRunSpeed, CFG.maxRunSpeed);
      else if (onFloor) vx *= 0.9;            // ground friction when idle (not in the air)

      if ((mask & A.UP) && onFloor) {
        // Grappling the ground while jumping adds impulse; heavy adds more.
        vy = jumpSpec ? jumpSpec.vy : -CFG.jumpImpulse;
        if (!jumpSpec && (mask & A.GRAP)) vy = (mask & A.HEAVY) ? -CFG.jumpSuper : -CFG.jumpGrapple;
        upLeft = jumpSpec ? jumpSpec.upTicks : Infinity;
      }
      // Holding up reduces gravity, which is what makes the high jumps high.
      const upHeld = jumpSpec ? upLeft > 0 : !!(mask & A.UP);
      if (upHeld) upLeft--;
      vy += (upHeld ? CFG.discGravityUp : CFG.discGravity) * DT;
      x += vx * DT;
      y += vy * DT;

      if (y + CFG.discRadius >= AR.floorY) { y = AR.floorY - CFG.discRadius; vy = 0; }

      // The centre barrier blocks discs but not the ball. sideSign is the half
      // the disc is currently on: +1 right of the barrier, -1 left of it.
      if (sideSign < 0) x = Math.min(x, AR.midX - 0.0417 - CFG.discRadius);
      else x = Math.max(x, AR.midX + 0.0417 + CFG.discRadius);

      x = clamp(x, AR.wallLeft + CFG.discRadius, AR.wallRight - CFG.discRadius);
      path.push({ t: (i + 1) * DT, x, y, vx, vy, onFloor });
    }
    return path;
  }

  // The four ramps (two at the centre, two at the goal mouths) are solid and
  // grappleable; near the centre spike they are often nearer than the ball.
  const RAMPS = [
    { x: 1.25, y: 39.58, w: 4.17, h: 1.67, a: 0.35 },
    { x: 59.58, y: 39.58, w: 4.17, h: 1.67, a: -0.35 },
    { x: 32.25, y: 39.58, w: 4.17, h: 1.67, a: 0.35 },
    { x: 28.58, y: 39.58, w: 4.17, h: 1.67, a: -0.35 }
  ];

  function rampDist(x, y) {
    let best = Infinity;
    for (const r of RAMPS) {
      const c = Math.cos(-r.a), s = Math.sin(-r.a);
      const dx = x - r.x, dy = y - r.y;
      const lx = dx * c - dy * s, ly = dx * s + dy * c;
      const ex = Math.max(Math.abs(lx) - r.w / 2, 0);
      const ey = Math.max(Math.abs(ly) - r.h / 2, 0);
      best = Math.min(best, Math.hypot(ex, ey));
    }
    return best;
  }

  /** Surface distance from a disc position to the nearest grappleable thing. */
  function grappleDistances(x, y, ball) {
    const R = CFG.discRadius;
    const ground = AR.floorY - CFG.discRadius - y;      // positive when above the floor
    const leftWall = x - (AR.wallLeft + R);
    const rightWall = (AR.wallRight - R) - x;
    const barrier = Math.abs(x - AR.midX) - 0.0417 - R;
    const ballD = ball ? Math.max(0, hyp(ball.x - x, ball.y - y) - CFG.ballRadius) : Infinity;
    // walls only count above the goal mouth; below it the mouth is open
    const walls = y < AR.goalMouthTopY ? Math.min(leftWall, rightWall) : Infinity;
    return { ground: Math.max(0, ground), barrier: Math.max(0, barrier), walls: Math.max(0, walls), ramps: rampDist(x, y), ball: ballD };
  }

  WDB.ballistics = { DT, stepBall, predictBall, grounded, simulateDisc, grappleDistances };
})(typeof window !== 'undefined' ? window : globalThis);
