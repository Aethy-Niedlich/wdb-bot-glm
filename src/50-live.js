/*
 * 50-live.js — read the live game through its own Box2D world.
 *
 * The game exposes its physics as a RequireJS module. We wrap
 * b2World.prototype.Step so that after every simulation step we hold the
 * exact positions and velocities of every body, plus the joints (the
 * grapple ropes). Nothing here mutates the simulation.
 *
 * The one thing the physics world does not tell us is which disc is ours, so
 * the main loop runs a short calibration: it holds a key for a few ticks and
 * watches which disc accelerates. The game only pushes the player whose input
 * it received, so that disc is us.
 */
(function (root) {
  'use strict';
  const WDB = root.WDBGLM || (root.WDBGLM = {});
  const PHYSICS_MODULE = 'physics/box2dweb/Box2DModuleGJMod';

  const live = {
    installed: false,
    module: null,
    tick: 0,
    bodies: [],
    discs: [],
    ball: null,
    joints: [],
    selfId: null,
    selfTeam: null,
    stamina: WDB.CFG.staminaMax,
    holding: false,
    ropeOther: false,
    countdown: 0,
    resetArmed: false,
    stillTicks: 0,
    error: ''
  };

  function findModule() {
    try {
      const req = root.requirejs;
      if (!req || !req.s || !req.s.contexts || !req.s.contexts._) return null;
      return req.s.contexts._.defined[PHYSICS_MODULE] || null;
    } catch (e) { return null; }
  }

  function bodyRadius(body) {
    try {
      for (let f = body.GetFixtureList(); f; f = f.GetNext()) {
        const sh = f.GetShape();
        if (typeof sh.GetRadius === 'function') return sh.GetRadius();
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function bodyId(body) {
    try {
      const ud = body.GetUserData();
      if (ud && typeof ud === 'object' && ud.arrayID != null) return ud.arrayID;
    } catch (e) { /* ignore */ }
    return null;
  }

  function bodyName(body) {
    try {
      const ud = body.GetUserData();
      if (ud && ud.s && ud.s.n) return String(ud.s.n);
    } catch (e) { /* ignore */ }
    return '';
  }

  function bodyTeam(body) {
    try {
      const ud = body.GetUserData();
      if (ud && typeof ud === 'object' && typeof ud.team === 'number') return ud.team;
    } catch (e) { /* ignore */ }
    return null;
  }

  function readBody(body) {
    const p = body.GetPosition();
    const v = body.GetLinearVelocity();
    let mass = 0;
    try { mass = body.GetMass(); } catch (e) { /* ignore */ }
    return {
      id: bodyId(body),
      name: bodyName(body),
      team: bodyTeam(body),
      type: body.GetType(),
      x: p.x, y: p.y, vx: v.x, vy: v.y,
      r: bodyRadius(body),
      mass
    };
  }

  function readWorld(world) {
    const bodies = [];
    for (let b = world.GetBodyList(); b; b = b.GetNext()) bodies.push(readBody(b));

    const discs = [];
    let ball = null;
    for (const b of bodies) {
      if (b.type !== 2) continue;
      if (b.name === 'DeathBall') { ball = b; continue; }
      if (b.r != null && b.r > 0.8 && b.r < 1.2 && b.mass > 0.5) discs.push(b);
    }
    if (!ball) {
      for (const b of bodies) {
        if (b.type === 2 && b.r != null && b.r > 0.9 && b.r < 1.2 && b.mass > 0 && b.mass < 0.5) { ball = b; break; }
      }
    }

    const joints = [];
    try {
      for (let j = world.GetJointList(); j; j = j.GetNext()) {
        const a = bodyId(j.GetBodyA()), b = bodyId(j.GetBodyB());
        joints.push({ a, b });
      }
    } catch (e) { /* ignore */ }

    live.tick++;
    live.bodies = bodies;
    live.discs = discs;
    live.ball = ball;
    live.joints = joints;

    // Which disc is ours? If we already know, keep it while it exists.
    if (live.selfId != null) {
      if (!discs.some(d => d.id === live.selfId)) live.selfId = null;
    }
    if (live.selfId == null && discs.length === 1) live.selfId = discs[0].id;
    if (live.selfId == null && discs.length > 1) {
      // A team known from an earlier round narrows it to one disc in a 1v1.
      if (live.selfTeam != null) {
        const cand = discs.filter(d => d.team === live.selfTeam);
        if (cand.length === 1) live.selfId = cand[0].id;
      }
    }
    const self = discs.find(d => d.id === live.selfId) || null;
    if (self && self.team != null) live.selfTeam = self.team;
    if (self && live.selfTeam == null) {
      // The team is fixed for the whole match and a team always spawns on its
      // own half, so the side we are on at a kickoff tells us the team.
      live.selfTeam = self.x > WDB.CFG.arena.midX ? 2 : 3;
    }

    // Rope state: a joint that links us to the ball means we hold it.
    live.holding = false;
    live.ropeOther = false;
    if (self && ball) {
      for (const j of joints) {
        const pair = (j.a === self.id && j.b === ball.id) || (j.b === self.id && j.a === ball.id);
        if (pair) live.holding = true;
        else if (j.a === self.id || j.b === self.id) live.ropeOther = true;
      }
    }

    // Stamina is not on the body; track it from the rope state.
    if (live.holding) live.stamina = Math.max(0, live.stamina - WDB.CFG.grappleDrain);
    else live.stamina = Math.min(WDB.CFG.staminaMax, live.stamina + WDB.CFG.grappleRefill);

    // A round reset: the ball is back on the centre spike and standing still.
    const AR = WDB.CFG.arena;
    if (ball) {
      const atCentre = Math.abs(ball.x - AR.midX) < 1.2 && Math.abs(ball.y - 37.05) < 1.5;
      const still = Math.hypot(ball.vx, ball.vy) < 0.35;
      if (atCentre && still) {
        live.stillTicks++;
        if (live.stillTicks > 6 && !live.resetArmed) {
          live.resetArmed = true;
          live.countdown = 91;
        }
      } else {
        live.stillTicks = 0;
        if (live.resetArmed && (Math.abs(ball.x - AR.midX) > 2 || Math.hypot(ball.vx, ball.vy) > 1)) {
          live.resetArmed = false;
        }
      }
    }
    if (live.countdown > 0) live.countdown--;
  }

  function install() {
    if (live.installed) return true;
    const mod = findModule();
    if (!mod || !mod.Dynamics) return false;
    const proto = mod.Dynamics.b2World.prototype;
    if (proto.__wdbGlmHooked) { live.installed = true; live.module = mod; return true; }
    const original = proto.Step;
    proto.Step = function () {
      const result = original.apply(this, arguments);
      try { readWorld(this); } catch (e) { live.error = String(e && e.message || e); }
      return result;
    };
    proto.__wdbGlmHooked = true;
    live.installed = true;
    live.module = mod;
    return true;
  }

  /** The world object the controller consumes. */
  function world() {
    const self = live.discs.find(d => d.id === live.selfId) || null;
    const ball = live.ball ? { x: live.ball.x, y: live.ball.y, vx: live.ball.vx, vy: live.ball.vy } : null;
    const discs = live.discs.map((d, i) => ({
      slot: i, x: d.x, y: d.y, vx: d.vx, vy: d.vy,
      team: d.team, stamina: d.id === live.selfId ? live.stamina : WDB.CFG.staminaMax,
      swing: d.id === live.selfId && (live.holding || live.ropeOther) ? { b: live.holding ? 0 : -1 } : null,
      heavy: false
    }));
    const selfSlot = live.discs.findIndex(d => d.id === live.selfId);
    return WDB.world.fromParts({
      tick: live.tick,
      ftu: live.countdown > 0 ? 1 : -1,
      fte: -1,
      discs, ball,
      heldBy: live.holding ? selfSlot : null,
      selfSlot,
      attackSign: self ? (WDB.CFG.attackSignForTeam[self.team] || 1) : 1
    });
  }

  WDB.live = {
    state: live,
    install,
    world,
    isReady: () => live.installed && live.discs.length > 0 && live.selfId != null,
    calibrate: (deltas) => {
      // deltas: { [discId]: vx delta } measured while a probe key was held
      let best = null, bestD = 0.15;
      for (const d of live.discs) {
        const dv = deltas[d.id];
        if (dv != null && dv > bestD) { bestD = dv; best = d; }
      }
      if (best) { live.selfId = best.id; if (best.team != null) live.selfTeam = best.team; return true; }
      return false;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
