/*
 * 60-main.js — the userscript entry point.
 *
 * Installs the physics hook, finds out which disc is ours, and on every game
 * step asks the controller for one input mask and presses the matching keys.
 */
(function (root) {
  'use strict';
  const WDB = root.WDBGLM || (root.WDBGLM = {});
  if (root.__wdbGlmBot) return;
  root.__wdbGlmBot = true;

  const A = WDB.A;
  const KEYS = {
    1: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    2: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    4: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
    8: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
    16: { key: 'x', code: 'KeyX', keyCode: 88 },
    32: { key: 'z', code: 'KeyZ', keyCode: 90 }
  };

  const bot = {
    enabled: true,
    held: 0,
    lastMask: 0,
    decisions: 0,
    calState: 'idle',
    calTicks: 0,
    calBefore: null,
    status: 'starting'
  };

  function sendKey(bit, down) {
    const k = KEYS[bit];
    if (!k) return;
    const target = document.getElementById('gamerenderer') || document;
    const ev = document.createEvent('HTMLEvents');
    ev.initEvent(down ? 'keydown' : 'keyup', true, false);
    ev.keyCode = k.keyCode;
    ev.which = k.keyCode;
    ev.key = k.key;
    ev.code = k.code;
    target.dispatchEvent(ev);
  }

  function applyMask(mask) {
    for (const bit of Object.keys(KEYS)) {
      const b = Number(bit);
      const want = !!(mask & b);
      const have = !!(bot.held & b);
      if (want && !have) sendKey(b, true);
      if (!want && have) sendKey(b, false);
    }
    bot.held = mask;
  }

  function releaseAll() { applyMask(0); }

  function calibrate() {
    const live = WDB.live.state;
    if (live.selfId != null) { bot.calState = 'idle'; return; }
    if (live.discs.length < 2) return;

    if (bot.calState === 'idle') {
      bot.calBefore = {};
      for (const d of live.discs) bot.calBefore[d.id] = d.vx;
      bot.calTicks = 0;
      bot.calState = 'probe';
      return;
    }
    if (bot.calState === 'probe') {
      applyMask(A.LEFT);            // the probe: only our disc answers to it
      bot.calTicks++;
      if (bot.calTicks >= 4) {
        const deltas = {};
        for (const d of live.discs) {
          const before = bot.calBefore[d.id];
          if (before != null) deltas[d.id] = Math.abs(d.vx - before);
        }
        WDB.live.calibrate(deltas);
        bot.calState = 'idle';
        releaseAll();
      }
    }
  }

  function onTick() {
    const live = WDB.live.state;
    if (!WDB.live.isReady()) {
      if (live.discs.length >= 2 && live.countdown === 0) calibrate();
      return;
    }
    if (!bot.enabled) { releaseAll(); return; }

    let mask = 0;
    try {
      const world = WDB.live.world();
      mask = WDB.controller.decide(world);
      bot.status = world.holding ? 'holding the ball'
        : world.phase === 'countdown' ? 'waiting for the round'
        : 'playing';
    } catch (e) {
      bot.status = 'error: ' + (e && e.message || e);
      mask = 0;
    }
    bot.lastMask = mask;
    bot.decisions++;
    applyMask(mask);
  }

  let installed = false;
  const timer = setInterval(() => {
    if (installed) return;
    if (WDB.live.install()) {
      installed = true;
    }
  }, 250);

  // Poll at 60 Hz: the game steps at 30 Hz, so this sees every step at least
  // once. Decisions are made only when a new physics tick has arrived.
  let lastTick = -1;
  setInterval(() => {
    const live = WDB.live.state;
    if (!live.installed) return;
    if (live.tick === lastTick) return;
    lastTick = live.tick;
    onTick();
  }, 16);

  root.WDBGLM_API = {
    bot,
    enable: (v) => { bot.enabled = v !== false; if (!bot.enabled) releaseAll(); },
    status: () => ({
      ready: WDB.live.isReady(),
      status: bot.status,
      decisions: bot.decisions,
      mask: bot.lastMask,
      selfId: WDB.live.state.selfId,
      team: WDB.live.state.selfTeam,
      holding: WDB.live.state.holding,
      stamina: Math.round(WDB.live.state.stamina),
      discs: WDB.live.state.discs.length,
      error: WDB.live.state.error
    })
  };
})(typeof window !== 'undefined' ? window : globalThis);
