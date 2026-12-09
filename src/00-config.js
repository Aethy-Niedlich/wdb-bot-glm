/*
 * 00-config.js — engine facts and tunables.
 *
 * Everything here was measured against the real game core (bonk-core.mjs),
 * not guessed. Units are metres and seconds; the map is 730x500 px at 12 px/m.
 */
(function (root) {
  'use strict';
  const WDB = root.WDBGLM || (root.WDBGLM = {});

  const CFG = {
    version: '1.0.0',

    // ---- engine facts (measured, see docs/engine-facts.md) ----
    fps: 30,
    discGravity: 20,          // m/s^2, y-down (jump apex 2.52 m from vy=-10)
    ballGravity: 10,          // the DeathBall falls at half gravity
    discRadius: 1.0,
    ballRadius: 1.0417,
    jumpImpulse: 10,          // vy -= 10 when up is pressed on the ground
    jumpGrapple: 13.5,        // UP + grapple: the rope adds impulse (measured 5.4 m)
    jumpSuper: 23.33,         // UP + heavy + grapple: the super jump (measured 14.3 m)
    discGravityUp: 8.1,       // gravity while up is held (measured; 20.1 otherwise)
    moveAccel: 12,            // m/s^2 on the ground
    maxRunSpeed: 8,           // terminal speed (linear damping)
    grappleRange: 10,         // surface distance
    grappleGate: 500,         // stamina needed to fire
    grappleDrain: 4,          // stamina per tick while attached
    grappleRefill: 3,         // stamina per tick while idle
    staminaMax: 1000,

    // ---- arena (world metres, y-down; the map origin is at 30.4167, 20.8333) ----
    arena: {
      minX: 0, maxX: 60.8333,
      minY: 0, maxY: 41.6667,
      floorY: 39.5833,        // top of the base floor
      midX: 30.4167,          // centre barrier (blocks discs, not the ball)
      wallLeft: 1.87,         // inner face of the left wall (above the goal mouth)
      wallRight: 58.96,
      goalMouthTopY: 27.04,   // side walls stop here; below is the open goal mouth
      goalLineLeft: -22.7,    // ball centre beyond this = left cap zone hit
      goalLineRight: 83.54,
      pocketWallLeft: -32.08,
      pocketWallRight: 92.92
    },

    // team 2 (red) attacks the left cap zone (ty=2); team 3 (blue) attacks the right (ty=3)
    attackSignForTeam: { 2: -1, 3: 1 },

    // ---- behaviour tunables ----
    catchJumpDist: 5.2,       // start the catch jump when this far from the ball horizontally
    catchGrappleMargin: 0.35, // ball must be this much nearer than any other surface
    catchLethalMargin: 0.55,  // keep this much surface clearance while catching
    throwMinSpeed: 8.5,       // do not release below this ball speed
    throwReserve: 180,        // keep this much grapple stamina
    throwHorizon: 2.6,        // seconds of ball flight to score a release
    defendDepth: 9,           // metres in front of our goal mouth when defending
    saveHorizon: 1.6,         // seconds of ball flight to plan a save
    dodgeHorizon: 0.8,        // seconds used for the survival check
    kickoffRushX: 4.5         // how close to the barrier to stand at a kickoff
  };

  // Action mask bits, identical to the game's input encoding.
  const A = { LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, HEAVY: 16, GRAP: 32 };

  WDB.CFG = CFG;
  WDB.A = A;
})(typeof window !== 'undefined' ? window : globalThis);
