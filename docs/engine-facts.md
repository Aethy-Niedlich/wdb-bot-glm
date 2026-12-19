# Engine facts measured for this bot

Everything below was measured by stepping the real game core (`sim/vendor/bonk-core.mjs`)
with the official WeiRd DeAth BalL map, not read off a wiki. Units are metres and seconds.
The world is 730 x 500 map pixels at 12 px/m, so 60.833 x 41.667 m, with y pointing **down**.

## Tick and bodies

* 30 ticks per second, one physics substep.
* Player disc: radius 1.0, centre rests at y = 38.583 (floor top 39.583).
* DeathBall: radius 1.0417, mass about 0.17, named `DeathBall` in the body's user data.
* The map's geometry lives in `state.physics` as `{shapes, fixtures, bodies}`; the
  fixture flags (`d` death, `np` non-physical, `ng` no grapple, `ig` inner grapple)
  are on the fixtures, the `sk` shrink flag on the shapes.

## Movement

* Disc gravity: **20 m/s²** downward. A jump sets `vy = -10`, so the apex is 2.52 m
  above the standing centre and the airtime is about 1 s.
* Horizontal push: **12 m/s²**; the terminal running speed is about **8 m/s**.
* The jump only fires when `|vy| < 4` and a downward ray of `radius + 0.15` hits
  something. A disc that is climbing a ramp (vy about -4.7) cannot jump.
* **Grapple jumps.** Grappling the ground while jumping adds impulse, and
  holding up reduces gravity from 20 to **8.1 m/s²**. Measured apexes: plain up
  2.3 m; up + grapple 5.4 m; up + grapple with up held 9.6 m; up + heavy +
  grapple (the super jump) **14.3 m**. RuleBoss's constants agree: its jump
  modes are -120, -135, -145 and -280 px/s, i.e. -10, -11.25, -12.1 and -23.3 m/s.
* The four ramps (two beside the centre spike, two at the goal mouths) are
  solid and grappleable. Near the spike they are often nearer than the ball,
  which is why a low jump there grabs a ramp instead of the ball.

## The ball

* Ball gravity is **10 m/s²**, half the disc gravity. This is the single most
  surprising number in the mode: a ball released at 10 m/s drops 5 m in a second.
* The ball does **not** bounce. Restitution is effectively zero: it sticks to the
  floor and to walls and stops.
* A rolling ball settles at **8 m/s**; a ball released faster decays to 8 within
  about a third of a second and then keeps 8.
* The ball passes **through the centre barrier** (the barrier's collision flags
  exclude the ball) but is stopped by the ramps at the goal mouth unless it is
  airborne over them.
* The ball is lethal on contact: a disc that touches it dies, and the **other team
  scores**. A ball entering a cap zone also scores for the cap zone's team.

## Arena

* Floor top: y = 39.583. The centre of the map is x = 30.417.
* Side walls exist only above y = 27.04; below that is the open goal mouth.
* Goal lines (ball centre): x < -22.7 scores for team 2 (left cap zone),
  x > 83.54 scores for team 3 (right cap zone).
* The centre barrier at x = 30.417 is 0.083 m wide and full height. It blocks
  discs (they stop at x = 31.458 from the right, 29.375 from the left) but not the
  ball.
* Two ramps flank the centre (x ≈ 28.6 and 32.3, rising toward the middle) and
  two more sit at the goal mouths (x ≈ 1.25 and 59.6). A ball rolling on the floor
  is stopped by the goal-mouth ramp; it has to be lofted over it.

## Grapple

* Range: **10 m** to the surface. The nearest valid surface wins.
* It skips non-physical fixtures, cap zones, `noGrapple` fixtures and frozen
  bodies. It does **not** skip death fixtures: the DeathBall is grappleable.
* Stamina (`a1a`): fires above **500**, drains **4 per tick** while attached,
  refills **3 per tick** while idle (1000 max). That is about 5 s of use and 6.7 s
  to refill.
* At the kickoff the ball sits on the centre spike at (30.42, 37.05). The catch
  window from the right is around x = 33-34, y = 36-37: jump at about x = 36 and
  grapple at the apex. Closer than that and the disc's own body touches the ball.
* The centre barrier is often skipped as a grapple target even when it is
  marginally nearer than the ball; the ball can be grabbed from x ≈ 33-34 even
  though the barrier is 0.2 m closer by pure distance.

## Round state

* `ftu` counts the countdown down from 90 to -1; inputs are inert until `ftu == -1`.
  Skipping 91 idle steps after `createNewState` lands exactly on the first live tick.
* A goal sets `fte = 90` (a countdown to the next round). A disc death sets
  `fte = 0` and ends the round immediately.
* `state.scores` is indexed by team id: index 2 is team 2 (red), index 3 is team 3
  (blue). Team 2 spawns on the right and attacks the left cap zone; team 3 spawns
  on the left and attacks the right.

## The throw problem (why the bot is still a defender)

The ball is held on a rope of fixed length. Releasing it while it is behind the
disc sends it straight through the disc, because the ball is always on the far
side of the disc from the direction of travel. The measured drag speed reaches
18 m/s, but a release from the floor is lethal unless the disc jumps at exactly
the right moment.

The intended technique is the one a human uses: super-jump (14.3 m) to get above
the ball, grapple it from behind, then swing it over the head and release on the
upswing, when the ball is above the disc and its flight cannot come back through
it. The four jump modes and a swing release planner are implemented, but two
problems remain: the engine's weak air control carries a jumping disc into the
ball during the spike grab, and the release planner's good windows are rare. The
bot therefore releases only when the flight is provably safe and on target, and
otherwise keeps the ball.
