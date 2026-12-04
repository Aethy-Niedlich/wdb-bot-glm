// sim/setup.mjs — fetch the game's own core so the simulator can run.
//
// The bot does not reimplement bonk.io's physics. These four files are the
// game's engine and the official WDB map, taken from the public reference
// repository. Run this once before the simulator.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'vendor');
const BASE = 'https://raw.githubusercontent.com/Aethy-Niedlich/wdb-bot/main/';
const FILES = [
  ['reference/bonk-core.mjs', 'bonk-core.mjs'],
  ['reference/Box2DModuleGlMod.js', 'Box2DModuleGlMod.js'],
  ['reference/SafeTrig.js', 'SafeTrig.js'],
  ['WDB_live_map.json', 'WDB_live_map.json']
];

fs.mkdirSync(out, { recursive: true });
for (const [remote, local] of FILES) {
  const res = await fetch(BASE + remote);
  if (!res.ok) throw new Error(`${remote}: HTTP ${res.status}`);
  const text = await res.text();
  fs.writeFileSync(path.join(out, local), text);
  console.log(`fetched ${local} (${(text.length / 1024).toFixed(0)} KB)`);
}
console.log('done. the simulator can run now.');
