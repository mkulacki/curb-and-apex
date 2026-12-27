// Writes the roads and kerbs the website's race page draws (leaderboard/site/tracks/<track>-<layout>.json) from the track
// data of the installed AC EVO. Run it again (npm run site:tracks) after a game update that adds or changes a track.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as trackdata from '../trackdata.js';
import { roadUrl } from '../../leaderboard/site/race.js';

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../leaderboard/site');
const EVERY_M = 4; // between two points of the road
const flat = (l, step = 1) => l.x.flatMap((x, i) => (i % step ? [] : [Math.round(x * 10), Math.round(l.z[i] * 10)]));

fs.mkdirSync(path.join(SITE, 'tracks'), { recursive: true });
let count = 0, bytes = 0;
for (const t of trackdata.catalog()) for (const l of t.layouts) {
  const m = trackdata.modelById(t.id, l.key);
  if (!m) { console.error(`no road: ${t.name} ${l.name}`); continue; }
  const step = Math.max(1, Math.round(EVERY_M / m.step));
  const s = JSON.stringify({ left: flat(m.left, step), right: flat(m.right, step), kerbs: m.kerbs.map((k) => ({ in: flat(k.in), out: flat(k.out) })) });
  fs.writeFileSync(path.join(SITE, roadUrl(t.name, l.name)), s);
  count++; bytes += s.length;
}
console.log(`${count} roads, ${Math.round(bytes / 1024)} KB`);
