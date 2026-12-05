// sim/opponents.mjs — the benchmark opponents.
//
// They are deliberately simple: the point is to measure the GLM bot, not to
// build a league. "chaser" is a weak version of the same idea (run at the
// ball, jump, grab) without any planning.
import { maskToInput } from './engine.mjs';

const A = { LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, HEAVY: 16, GRAP: 32 };

export function makeOpponent(kind, seed = 1) {
  if (kind === 'idle') {
    return { name: 'idle', decide: () => 0 };
  }

  if (kind === 'random') {
    let s = seed >>> 0;
    const rnd = () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      name: 'random',
      decide: () => {
        let m = 0;
        if (rnd() < 0.45) m |= A.LEFT;
        if (rnd() < 0.45) m |= A.RIGHT;
        if (rnd() < 0.12) m |= A.UP;
        if (rnd() < 0.12) m |= A.DOWN;
        if (rnd() < 0.08) m |= A.GRAP;
        return m;
      }
    };
  }

  // chaser
  let holdTicks = 0;
  return {
    name: 'chaser',
    decide(world) {
      if (!world || !world.self || !world.ball) return 0;
      const self = world.self, ball = world.ball;
      const AR = world.arena;
      const onFloor = self.y >= AR.floorY - 1.08 && Math.abs(self.vy) < 4;

      if (world.holding) {
        holdTicks++;
        let m = A.GRAP;
        if (world.attackSign > 0) m |= A.RIGHT; else m |= A.LEFT;
        if (holdTicks > 30 || self.stamina < 250) { holdTicks = 0; return A.UP; }
        return m;
      }
      holdTicks = 0;

      const dx = ball.x - self.x;
      let m = 0;
      if (Math.abs(dx) > 1.2) m |= dx > 0 ? A.RIGHT : A.LEFT;
      if (onFloor && Math.abs(dx) < 5.0) m |= A.UP;
      if (!onFloor) {
        const gx = Math.hypot(ball.x - self.x, ball.y - self.y) - 1.0417;
        const ground = AR.floorY - 1 - self.y;
        const barrier = Math.abs(self.x - AR.midX) - 1.04;
        const walls = self.y < AR.goalMouthTopY
          ? Math.min(self.x - (AR.wallLeft + 1), (AR.wallRight - 1) - self.x) : Infinity;
        if (gx < 8.5 && gx < Math.min(ground, barrier, walls) - 0.05) m |= A.GRAP;
      }
      return m;
    }
  };
}

export { maskToInput };
