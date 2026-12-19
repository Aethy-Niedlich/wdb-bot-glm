# WDB Bot GLM

A physics-planning bot for **WeiRd DeAth BalL** on [bonk.io](https://bonk.io), written as a solo side project and tested against the real game core rather than a reimplementation of it.

The bot does not learn from pixels or from a policy network. It reads the game's own Box2D world, predicts the ball with a calibrated flight model, and every tick searches a handful of its own candidate movements for the one that leads to the earliest safe catch, the best clearance from the lethal ball, or a safe release.

```
                 ┌──────────────────────────────┐
   bonk.io page  │  b2World.prototype.Step       │
   (userscript)  │    └── read bodies + joints   │
                 └──────────────┬───────────────┘
                                │ plain world object
                 ┌──────────────▼───────────────┐
                 │  controller.decide(world)    │
                 │  ├─ planCatch (jump + grab)  │
                 │  ├─ dodge (max clearance)    │
                 │  ├─ throw (safe release)     │
                 │  └─ defend                   │
                 └──────────────┬───────────────┘
                                │ 6-bit input mask
                       keydown / keyup on #gamerenderer
```

The same controller runs in two places:

* **In the browser** (`dist/wdb-bot-glm.user.js`), through a `b2World.Step` hook and synthetic key events.
* **In Node** (`sim/`), against the real `bonk-core.mjs` engine with the official WDB map, so every change can be measured in real matches.

---

## Measured results

All matches are 1v1 on the official WeiRd DeAth BalL map, 60 s limit, both sides alternated. The engine is the game's own core; nothing is faked.

| opponent | matches | W | L | T | goals for | goals against | deaths |
|---|---:|---:|---:|---:|---:|---:|---:|
| idle (stands still) | 20 | 0 | 0 | 20 | 0 | 0 | 0 |
| chaser (runs at the ball, jumps, grabs) | 20 | 20 | 0 | 0 | 20 | 0 | 0 |
| random keys | 20 | 12 | 0 | 8 | 12 | 0 | 0 |

The bot never died and never conceded in these 60 matches (re-verified after the jump-mode changes with 10 chaser, 6 random and 4 idle matches: same record, zero deaths). The wins against the chaser come from the game's own rule: the ball is lethal, so an opponent that walks into it dies and the other team scores. The bot's job is to be the team that does not touch it.

That is an honest description of what this bot is: **a defender**. It catches rolling shots (the save scenario in `sim/scenario.mjs`), keeps the ball away from its own goal, and waits for the opponent to make the mistake. It is not yet a reliable scorer; see *What it cannot do* below.

---

## What it does

* **Reads the exact state.** A `b2World.Step` wrapper reads every body's position and velocity after each simulation step, plus the joints. No pixel tracking, no guessing from the renderer.
* **Predicts the ball.** The DeathBall falls at half gravity (10 m/s², measured), never bounces, and settles at 8 m/s when rolling. `src/20-ballistics.js` reproduces that, including the sticky walls and the open goal mouths.
* **Plans a catch.** Every tick it simulates ~300 candidate movements (four jump modes × direction × timing × follow-through) against the predicted ball and picks the earliest one that puts the ball within grapple range while it is the nearest surface, without ever touching it.
* **Uses the grapple jumps.** Plain up is a 2.3 m hop; up + grapple is 5.4 m; holding up makes it 9.6 m; up + heavy + grapple is the 14.3 m super jump. Holding up cuts gravity from 20 to 8.1 m/s². All four are measured and modelled.
* **Plans the release.** While holding, it predicts the swing's future positions and scores a release at each moment (net, over the barrier, near an enemy, own net, near itself), then lets go on the best one — or escapes by releasing away from the ball when it swings back too close.
* **Vetoes unsafe actions.** The action it is about to take is simulated first; if it would touch the ball, it tries alternatives and takes the one with the most clearance.
* **Dodges.** When the ball's flight would come within killing range, it simulates each escape and takes the one with the most clearance.
* **Holds the ball.** The ball is lethal, so holding it denies the opponent. The bot keeps the rope short and brakes its own drift so the slack rope cannot swing the ball into it.
* **Knows the arena.** The map's geometry (side walls that stop at the goal mouth, the centre barrier that blocks discs but not the ball, the ramps at the goal mouth) is encoded from the official map and used by the flight model.

## What it cannot do

* **It cannot reliably throw the ball into the enemy net yet.** The intended technique — super-jump above the ball, grapple it from behind, swing it over your head and release on the upswing — is now modelled (four jump modes, a swing release planner and an escape release), but the engine's weak air control still makes the spike grab lethal, and the release planner's good windows are rare. The bot releases only when the flight is provably safe and on target. The measurements are in [`docs/engine-facts.md`](docs/engine-facts.md).
* **It still does not grab the ball off the centre spike.** The four ramps beside the spike are closer than the ball, and the engine's weak air control carries a jumping disc into the ball; the super-jump grab is modelled but disabled until that landing is solved. The bot waits for the ball to come off the spike.
* **It identifies itself by probing.** The game does not say which disc is yours, so the bot holds a key for four ticks and watches which disc accelerates. In a room with more than two players this can pick the wrong disc; the team is then inferred from the kickoff side.

---

## Repository layout

```
src/
  00-config.js        engine facts and tunables (measured, not guessed)
  10-util.js          math helpers
  20-ballistics.js    ball flight model + disc motion model
  30-world.js         one world shape for the simulator and the live page
  40-controller.js    the brain: catch, dodge, hold, throw, defend
  50-live.js          the browser adapter: b2World.Step hook, self calibration
  60-main.js          the userscript loop and key dispatch
sim/
  setup.mjs           fetches the game's own core into sim/vendor/
  vendor/             bonk-core.mjs, Box2D, the official map (not committed)
  engine.mjs          headless engine loader
  opponents.mjs       idle / chaser / random
  run.mjs             match runner and report
  scenario.mjs        place the bot in a situation and watch it react
  trace.mjs           tick-by-tick trace of one match
test/core.test.mjs    unit tests (node --test)
tools/build.mjs       concatenates src/ into dist/wdb-bot-glm.user.js
docs/engine-facts.md  what was measured about the game
```

## Run it

```bash
# fetch the game's own core (once; needs internet)
node sim/setup.mjs

# unit tests
node --test test/core.test.mjs

# real-engine benchmark
node sim/run.mjs --matches 20 --opponent chaser
node sim/run.mjs --matches 20 --opponent random
node sim/run.mjs --matches 20 --opponent idle

# one match, tick by tick
node sim/trace.mjs chaser 0

# a rolling shot at our goal
node sim/scenario.mjs shot

# build the userscript
node tools/build.mjs
```

Node 20+ is enough; there are no npm dependencies.

## Install the userscript

1. Install Tampermonkey or Violentmonkey.
2. Build the userscript: `node tools/build.mjs` writes `dist/wdb-bot-glm.user.js`. Create a new userscript with that file's contents.
3. Open a **private** WDB room on bonk.io and reload the page with the bot installed.
4. The bot plays with **Arrow keys**, **X** for heavy and **Z** for grapple. If your keybinds are different, change `KEYS` in `src/60-main.js` and rebuild.

The bot exposes `window.WDBGLM_API.status()` in the console and `WDBGLM_API.enable(false)` to stop it.

## Etiquette

This bot is for private rooms, practice and self-play. Do not use it to gain an advantage over people in public matches. bonk.io's terms of service and the rules of any room you join apply.

## Provenance

Written from scratch against the observable behaviour of the game. The engine files in `sim/vendor/` are the game's own core, fetched by `sim/setup.mjs` so the simulator runs the real physics; they are not redistributed as part of the bot. The map is bonk.io community content (map id 80622, "WeiRd DeAth BalL", by jin0412).

The following projects were used as reference material for understanding the mode and the protocol: the GreasyFork "WDB Bot (practice)" script by Bobby Xq, and Aethy-Niedlich's `wdb-bot`, `wdb-rl-bot`, `wdb-bonk-bot` and `wdb-bot-autonomous`.

## Licence

MIT for the code in this repository. bonk.io, its game code and its maps remain the property of their respective owners.
