// sim/engine.mjs — load the real game core headlessly and step it.
//
// This is the same bonk-core.mjs the game runs in the browser, with the DOM,
// PIXI and audio stubs it needs. Nothing about the physics is reimplemented.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

let cached = null;

export async function createEngine() {
  if (cached) return cached;

  globalThis.window = globalThis; globalThis.self = globalThis;
  try { Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node' }, configurable: true }); } catch {}
  globalThis.document = {
    createElement: () => ({ getContext: () => null, style: {}, width: 0, height: 0 }),
    body: { appendChild() {} }, getElementById: () => null
  };
  globalThis.requestAnimationFrame = cb => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = id => clearTimeout(id);
  const rdr = { width: 0, height: 0, resize() {}, render() {}, destroy() {}, view: {}, stage: { children: [] }, forceRendererSize() {}, backgroundColor: 0 };
  globalThis.PIXI = {
    autoDetectRenderer: () => ({ ...rdr }), settings: {}, utils: {},
    Container: class { addChild() {} },
    Graphics: class { beginFill() {} lineStyle() {} drawRect() {} beginTextureFill() {} },
    Text: class { constructor() { this.resolution = 1; this.width = 100; this.height = 20; this.x = 0; this.y = 0; this.alpha = 1; this.visible = true; } },
    filters: { AdjustmentFilter: class {}, BlurFilter: class {}, FXAAFilter: class {} },
    resources: { SVGResource: class { load() { return Promise.resolve(); } } }
  };
  globalThis.AudioContext = class { constructor() { this.destination = {}; } createGain() { return { connect() {}, gain: { value: 0 } }; } };
  globalThis.peerjs = { peerjs: { Peer: class {} } };
  globalThis.Howl = class { constructor() {} play() {} volume() { return this; } stereo() { return this; } on() {} };
  globalThis.GameResources = { soundStrings: { capIncrease: '', capDecrease: '', discDisc: '', platBounce: '' }, svgStrings: {} };
  globalThis.dcodeIO = { PSON: { StaticPair: class { constructor(d) { this.dict = d; } encode() { return { toBase64: () => '' }; } decode() { return {}; } } } };

  const vendor = (f) => path.join(here, 'vendor', f);
  for (const f of ['bonk-core.mjs', 'Box2DModuleGlMod.js', 'SafeTrig.js', 'WDB_live_map.json']) {
    if (!fs.existsSync(vendor(f))) {
      throw new Error(`missing sim/vendor/${f} — run: node sim/setup.mjs`);
    }
  }
  { const src = fs.readFileSync(vendor('SafeTrig.js'), 'utf8'); (0, eval)(src + '\n;globalThis.SafeTrig = SafeTrig;'); }
  let amd = null;
  globalThis.define = (...a) => {
    const f = a[a.length - 1];
    if (typeof f !== 'function') { amd = f; return; }
    const deps = a.find(x => Array.isArray(x)) || [];
    const ex = {}, mo = { exports: ex };
    let v = deps.map(d => d === 'exports' ? ex : d === 'module' ? mo : globalThis[d]);
    if (!deps.length && f.length) v = [ex, mo].slice(0, f.length);
    const r = f(...v);
    amd = (r != null) ? r : (Object.keys(ex).length ? ex : mo.exports);
  };
  globalThis.define.amd = true;
  let box2d = require(vendor('Box2DModuleGlMod.js'));
  const ok = x => x && typeof x === 'object' && (x.Common || x.Dynamics);
  box2d = ok(box2d) ? box2d : ok(globalThis.Box2D) ? globalThis.Box2D : ok(amd) ? amd : amd;

  const bonk = (await import('./vendor/bonk-core.mjs')).createBonkCore(box2d, { thumbScale: 1 });
  const step = bonk.Physics.prototype.step;
  const FPS = 30, SUB = 1;
  const map = JSON.parse(fs.readFileSync(vendor('WDB_live_map.json'), 'utf8'));
  const settings = { tea: true, mo: 'sp', bal: 1, gt: 1, wl: 1, q: 1, map };

  function createRound(seed = 0, players = [{ id: 0, team: 2 }, { id: 1, team: 3 }]) {
    let s = bonk.Physics.createNewState(players, map, seed, false, null, settings, false);
    for (let k = 0; k < 91; k++) {
      if (!s || s.fte === 0) break;
      s = step.call(bonk.Physics, s, [], null, FPS, settings, SUB);
    }
    return s;
  }

  function stepState(s, inputs) {
    return step.call(bonk.Physics, s, inputs, null, FPS, settings, SUB);
  }

  function ballOf(s) {
    const bodies = (s && s.physics && s.physics.bodies) || [];
    return bodies.find(b => b && b.s && b.s.n === 'DeathBall') || null;
  }

  cached = { bonk, step: stepState, createRound, ballOf, map, settings, FPS };
  return cached;
}

export const maskToInput = (mask) => ({
  left: !!(mask & 1), right: !!(mask & 2), up: !!(mask & 4),
  down: !!(mask & 8), action: !!(mask & 16), action2: !!(mask & 32)
});
