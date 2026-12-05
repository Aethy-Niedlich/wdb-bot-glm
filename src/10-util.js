/*
 * 10-util.js — small math and geometry helpers shared by every module.
 */
(function (root) {
  'use strict';
  const WDB = root.WDBGLM || (root.WDBGLM = {});

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const hyp = Math.hypot;
  const lerp = (a, b, t) => a + (b - a) * t;

  // Distance from a point to an axis-aligned rectangle (0 when inside).
  function rectDist(px, py, cx, cy, hw, hh) {
    const dx = Math.max(Math.abs(px - cx) - hw, 0);
    const dy = Math.max(Math.abs(py - cy) - hh, 0);
    return Math.hypot(dx, dy);
  }

  // Deterministic tiny PRNG so every match is reproducible from its seed.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  WDB.util = { clamp, sign, hyp, lerp, rectDist, mulberry32 };
})(typeof window !== 'undefined' ? window : globalThis);
