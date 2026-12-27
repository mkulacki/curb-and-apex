// The app's drawings, all SVG made here (no image files): the circuit from a lap's own positions and speeds, the race
// car that stands in for a missing render, the wheel medals of the achievements, the rev-counter gauge, the laps-per-day
// bars, the Race tab's session pictures and the road of the empty pages. Styles: public/style.css, "drawn graphics".
// Decoration only: every number a drawing shows also stands next to it as text, so the drawings are aria-hidden.
import { esc, api, getMirror } from './util.js';

const f1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
let uid = 0; // gradients and masks need an id that is unique on the page
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- the circuit
// one hue, dark (slow) to light (fast), on the dark tile every circuit is drawn on
export const SPEED_RAMP = ['#007185', '#03859c', '#039bb3', '#01b1cb', '#08c7e2', '#05defa', '#88edff', '#d2f8ff'];

const mid = (a, b) => [f1((a[0] + b[0]) / 2), f1((a[1] + b[1]) / 2)];
/** A smooth path through points (their middles joined by curves): the outline comes in whole units. */
function smooth(pts, closed = false) {
  if (pts.length < 3) return `M${pts.map((p) => p.join(' ')).join('L')}`;
  const s = closed ? mid(pts.at(-1), pts[0]) : pts[0];
  let d = `M${s.join(' ')}`;
  for (let i = closed ? 0 : 1; i < pts.length - 1; i++) d += `Q${pts[i].join(' ')} ${mid(pts[i], pts[i + 1]).join(' ')}`;
  return closed ? `${d}Q${pts.at(-1).join(' ')} ${s.join(' ')}Z` : `${d}L${pts.at(-1).join(' ')}`;
}

/** What the drawings need to know about an outline (src/service.js trackOutline), in the direction the maps are drawn. */
function geometry(o) {
  const pts = getMirror() ? o.points : o.points.map(([x, y]) => [o.w - x, y]); // north up; "Flip map" swaps left and right
  const n = pts.length, closed = Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]) < 60;
  const at = (i) => (closed ? pts[((i % n) + n) % n] : pts[clamp(i, 0, n - 1)]);
  // the direction of travel at a point, over a few points: one step is too short to be steady
  const dir = (i, k = 2) => { const a = at(i - k), b = at(i + k), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  // how close two parts of the track come: the road is drawn no wider than that (one crossing does not count)
  const near = [];
  for (let i = 0; i < n; i += 2) {
    let m = Infinity;
    for (let j = 0; j < n; j += 2) { const gap = Math.abs(i - j); if (Math.min(gap, closed ? n - gap : gap) > n / 12) m = Math.min(m, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])); }
    near.push(m);
  }
  const room = near.sort((a, b) => a - b)[Math.floor(near.length / 12)];
  return { pts, n, closed, at, dir, road: clamp(room * 0.7, 20, 36) };
}

/** The part of the 1000 x 1000 outline a drawing needs, so a long and flat circuit fills its tile too. boxes: names beside the road. */
function frame(pts, pad, boxes = []) {
  const xs = pts.map((p) => p[0]).concat(boxes.flatMap((b) => [b[0], b[2]])), ys = pts.map((p) => p[1]).concat(boxes.flatMap((b) => [b[1], b[3]]));
  let x = Math.min(...xs) - pad, y = Math.min(...ys) - pad, w = Math.max(...xs) + pad - x, h = Math.max(...ys) + pad - y;
  if (w < 400) { x -= (400 - w) / 2; w = 400; } // a hill climb is a line: not drawn huge
  if (h < 400) { y -= (400 - h) / 2; h = 400; }
  return { x: f1(x), y: f1(y), w: f1(w), h: f1(h) };
}

/** The line in runs of one speed colour, each a little into the next so no gap shows. */
function speedLine(g, speeds, width) {
  const lo = Math.min(...speeds), hi = Math.max(...speeds), last = SPEED_RAMP.length - 1;
  const band = speeds.map((v) => (hi - lo < 5 ? last : Math.round(((v - lo) / (hi - lo)) * last)));
  let out = '';
  for (let i = 0; i < g.n - 1;) {
    let j = i + 1;
    while (j < g.n - 1 && band[j] === band[i]) j++;
    out += `<path d="${smooth(g.pts.slice(i, j + 1))}" stroke="${SPEED_RAMP[band[i]]}"/>`;
    i = j;
  }
  if (g.closed) out += `<path d="M${g.pts[g.n - 1].join(' ')}L${g.pts[0].join(' ')}" stroke="${SPEED_RAMP[band[g.n - 1]]}"/>`;
  return `<g fill="none" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${out}</g>`;
}

/** Start / finish: a chequered strip across the road. */
function startLine(g, across, sq) {
  const [x, y] = g.pts[0], [dx, dy] = g.dir(g.closed ? 0 : 1), rows = Math.max(2, Math.round(across / sq));
  let cells = '';
  for (let c = 0; c < 2; c++) for (let r = 0; r < rows; r++) cells += `<rect x="${f1((c - 1) * sq)}" y="${f1((r - rows / 2) * sq)}" width="${sq}" height="${sq}" fill="${(c + r) % 2 ? '#0c0e11' : '#fff'}"/>`;
  return `<g transform="translate(${x} ${y}) rotate(${f1((Math.atan2(dy, dx) * 180) / Math.PI)})">${cells}</g>`;
}

/** Each corner of the lap: a red and white kerb inside its apex, and its name on the outside where there is room. */
function cornerArt(g, corners) {
  const step = g.pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - g.pts[i - 1][0], p[1] - g.pts[i - 1][1]) : 0), 0) / (g.n - 1);
  const half = Math.max(2, Math.round(34 / step));
  const placed = [];
  let kerbs = '', names = '';
  for (const c of corners) {
    const i = Math.round(c.at * (g.n - 1)), a = g.dir(i - half - 1), b = g.dir(i + half + 1);
    const turn = a[0] * b[1] - a[1] * b[0], side = Math.sign(turn);
    if (Math.abs(turn) < 0.12 && a[0] * b[0] + a[1] * b[1] > 0) continue; // hardly bends: no kerb to draw
    const edge = [];
    for (let k = i - half; k <= i + half; k++) {
      if (!g.closed && (k < 0 || k >= g.n)) continue;
      const [x, y] = g.at(k), d = g.dir(k), p = [f1(x - d[1] * side * (g.road / 2 + 3)), f1(y + d[0] * side * (g.road / 2 + 3))], q = edge.at(-1);
      if (!q || (p[0] - q[0]) * d[0] + (p[1] - q[1]) * d[1] > 0.5) edge.push(p); // a hairpin's inside is tighter than the kerb: it stops there
    }
    if (edge.length > 2) { const d = smooth(edge); kerbs += `<path class="cc-kerb-w" d="${d}"/><path class="cc-kerb-r" d="${d}"/>`; }
    // the name: beside the road on the outside of the corner, else inside it, else (no room) not at all
    const [x, y] = g.at(i), d = g.dir(i), wide = String(c.name).length * 15;
    for (const far of [16, 34, -20]) {
      const out = Math.sign(far), ox = d[1] * side * out, oy = -d[0] * side * out, off = g.road / 2 + Math.abs(far);
      const lx = x + ox * off, ly = y + oy * (off + 10), left = lx - wide * (ox < -0.45 ? 1 : ox > 0.45 ? 0 : 0.5);
      const box = [left, ly - 13, left + wide, ly + 13], clear = g.road / 2 + 5;
      if (g.pts.some(([px, py]) => px > box[0] - clear && px < box[2] + clear && py > box[1] - clear && py < box[3] + clear)) continue;
      if (placed.some((q) => q[0] < box[2] + 8 && q[2] > box[0] - 8 && q[1] < box[3] + 4 && q[3] > box[1] - 4)) continue;
      placed.push(box);
      names += `<text x="${f1(left + wide / 2)}" y="${f1(ly + 10)}">${esc(c.name)}</text>`;
      break;
    }
  }
  return { kerbs: `<g class="cc-kerbs">${kerbs}</g>`, names: `<g class="cc-names">${names}</g>`, boxes: placed };
}

/** A car on the lap that is as quick as the lap was: slow in the corners, fast on the straights (one lap in dur s). */
function runner(g, speeds, path, dur) {
  const cum = [0], t = [0];
  for (let i = 1; i < g.n; i++) {
    const ds = Math.hypot(g.pts[i][0] - g.pts[i - 1][0], g.pts[i][1] - g.pts[i - 1][1]);
    cum.push(cum[i - 1] + ds); t.push(t[i - 1] + ds / Math.max(30, (speeds[i] + speeds[i - 1]) / 2));
  }
  const keys = [];
  for (let k = 0; k <= 60; k++) keys.push(Math.round((k / 60) * (g.n - 1)));
  const share = (a, i) => (a[i] / (a.at(-1) || 1)).toFixed(4);
  const points = keys.map((i) => share(cum, i)).join(';'), times = keys.map((i) => share(t, i)).join(';'), tail = 0.07;
  const run = `dur="${dur}s" begin="1.6s" repeatCount="indefinite" calcMode="linear" keyTimes="${times}"`;
  return `<g class="cc-run" opacity="0"><set attributeName="opacity" to="1" begin="1.6s" fill="freeze"/>
    <path class="cc-tail" d="${path}" pathLength="1" stroke-dasharray="${tail} ${1 - tail}"><animate attributeName="stroke-dashoffset" ${run} values="${keys.map((i) => (tail - share(cum, i)).toFixed(4)).join(';')}"/></path>
    <g><path class="cc-car" d="M20 0C16 -7 8 -9 -2 -9L-15 -9 -15 9 -2 9C8 9 16 7 20 0Z"/><path d="M5 -5C8 -3 8 3 5 5L-5 5 -5 -5Z" fill="#0c0e11"/>
      <animateMotion ${run} keyPoints="${points}" rotate="auto" path="${path}"/></g></g>`;
}

/**
 * The big circuit: the road, a kerb at every corner, your line coloured by speed, start / finish, corner names and a
 * car lapping at the lap's own pace. o: {w, h, points, speeds}; corners: [{name, from, at, to}] (shares of the lap).
 */
export function circuitSvg(o, corners = []) {
  if (!o?.points?.length) return '';
  const g = geometry(o), path = smooth(g.pts, g.closed), id = `cc${++uid}`;
  const speeds = o.speeds?.length === g.n ? o.speeds : null;
  const c = cornerArt(g, corners.length <= 40 ? corners : []);
  const line = speeds ? speedLine(g, speeds, 9) : `<path d="${path}" fill="none" stroke="#00e5ff" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/>`;
  const f = frame(g.pts, g.road / 2 + 14, c.boxes);
  return `<svg class="circuit" viewBox="${f.x} ${f.y} ${f.w} ${f.h}" preserveAspectRatio="xMidYMid meet">
    <defs><mask id="${id}" maskUnits="userSpaceOnUse" x="-70" y="-70" width="1140" height="1140"><path class="cc-reveal" d="${path}" pathLength="1"/></mask></defs>
    <path class="cc-shade" d="${path}" stroke-width="${g.road + 22}"/><path class="cc-edge" d="${path}" stroke-width="${g.road + 5}"/>${c.kerbs}
    <path class="cc-road" d="${path}" stroke-width="${g.road}"/>${startLine(g, g.road + 8, 6)}
    <g mask="url(#${id})"><g class="cc-line">${line}</g></g>${c.names}
    ${still() || !speeds ? '' : runner(g, speeds, path, 16)}<circle class="cc-pin" r="13" hidden/></svg>`;
}

/** The scale under a speed-coloured circuit: slowest to fastest, with the lap's own numbers. */
export function speedKey(o) {
  if (!o?.speeds?.length) return '';
  return `<div class="speed-key"><span>${Math.min(...o.speeds)}</span><i style="background:linear-gradient(90deg,${SPEED_RAMP.join(',')})"></i><span>${Math.max(...o.speeds)} km/h</span></div>`;
}

/** Pointing at the big circuit shows the speed there, and the corner. box: the panel the circuit fills. */
export function bindCircuit(box, o, corners = []) {
  const svg = box?.querySelector('.circuit');
  if (!svg || !o?.speeds?.length) return;
  const { pts, n } = geometry(o), pin = svg.querySelector('.cc-pin');
  const tip = Object.assign(document.createElement('div'), { className: 'cc-tip', hidden: true });
  box.append(tip);
  const hide = () => { tip.hidden = true; pin.setAttribute('hidden', ''); };
  box.addEventListener('pointermove', (e) => {
    const m = svg.getScreenCTM(); if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    let i = 0, best = Infinity;
    pts.forEach((q, k) => { const d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d < best) { best = d; i = k; } });
    if (best > 90) { hide(); return; }
    const c = corners.find((x) => i / (n - 1) >= x.from && i / (n - 1) <= x.to);
    pin.setAttribute('cx', pts[i][0]); pin.setAttribute('cy', pts[i][1]); pin.removeAttribute('hidden');
    tip.innerHTML = `<b>${o.speeds[i]} km/h</b>${c ? ` <span>${esc(c.name)}</span>` : ''}`; tip.hidden = false;
    const r = box.getBoundingClientRect(), s = new DOMPoint(...pts[i]).matrixTransform(m);
    tip.style.left = `${clamp(s.x - r.left, 60, r.width - 60)}px`; tip.style.top = `${Math.max(40, s.y - r.top - 14)}px`;
  });
  box.addEventListener('pointerleave', hide);
}

/** A small circuit for lists and cards. px: the size it is shown at, so the lines keep their weight at any size. */
export function miniCircuit(o, px = 64) {
  if (!o?.points?.length) return '';
  const g = geometry(o), path = smooth(g.pts, g.closed), f = frame(g.pts, 60), u = Math.max(f.w * 0.8, f.h) / px;
  const speeds = o.speeds?.length === g.n ? o.speeds : null;
  const [x, y] = g.pts[0], [dx, dy] = g.dir(g.closed ? 0 : 1), h = (px > 120 ? 6 : 3.6) * u;
  return `<svg class="circuit mini-c" viewBox="${f.x} ${f.y} ${f.w} ${f.h}" aria-hidden="true">
    <path class="cc-edge" d="${path}" stroke-width="${f1((px > 120 ? 9 : 5.5) * u)}"/><path class="cc-road" d="${path}" stroke-width="${f1((px > 120 ? 7 : 4.5) * u)}"/>
    ${speeds ? speedLine(g, speeds, f1((px > 120 ? 2.4 : 1.7) * u)) : `<path d="${path}" fill="none" stroke="#00caf0" stroke-width="${f1(1.7 * u)}"/>`}
    <path d="M${f1(x - dy * h)} ${f1(y + dx * h)}L${f1(x + dy * h)} ${f1(y - dx * h)}" stroke="#fff" stroke-width="${f1(1.6 * u)}"/></svg>`;
}

/** "Choose a track": a circuit that does not exist, without speeds, corner names or a car (nothing was driven on it). */
const NOWHERE = [[230, 800], [420, 812], [600, 800], [760, 770], [850, 690], [840, 590], [750, 540], [640, 530], [590, 470], [640, 400], [760, 370], [860, 300], [850, 200], [750, 160], [620, 190], [500, 260], [390, 290], [270, 240], [160, 270], [110, 370], [150, 470], [260, 520], [290, 600], [210, 670], [130, 730], [150, 790]];
export function trackArt() {
  const d = smooth(NOWHERE, true);
  return `<svg class="circuit track-art" viewBox="40 90 890 800" aria-hidden="true"><path class="cc-shade" d="${d}" stroke-width="64"/><path class="cc-edge" d="${d}" stroke-width="46"/><path class="cc-road" d="${d}" stroke-width="34"/><path class="ta-line" d="${d}"/></svg>`;
}

// slots: a page puts circuitSlot(lapId) in its HTML and calls mountCircuits(root); each shape is read when it scrolls
// into view, once per lap. A lap without positions leaves its slot out (.none).
const shapes = new Map(); // lap id -> promise of its outline (null: none)
const shapeOf = (id) => { if (!shapes.has(id)) shapes.set(id, api(`/api/laps/${id}/outline`).catch(() => null)); return shapes.get(id); };
export const circuitSlot = (lapId, px = 64, cls = '') => (lapId ? `<span class="c-slot ${cls}" data-outline="${Number(lapId)}" data-px="${px}" aria-hidden="true"></span>` : '');
export function mountCircuits(root) {
  const io = new IntersectionObserver((seen) => {
    for (const e of seen) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      shapeOf(e.target.dataset.outline).then((o) => { e.target.innerHTML = miniCircuit(o, Number(e.target.dataset.px)); e.target.classList.add(o ? 'in' : 'none'); });
    }
  }, { rootMargin: '200px' });
  root.querySelectorAll('[data-outline]').forEach((el) => io.observe(el));
}

// ---------------------------------------------------------------- the race car: "no car yet", and cars without a render
const spokes = (x, y) => Array.from({ length: 10 }, (_, k) => { const a = (k * Math.PI) / 5; return `M${f1(x + 5 * Math.cos(a))} ${f1(y + 5 * Math.sin(a))}L${f1(x + 17 * Math.cos(a))} ${f1(y + 17 * Math.sin(a))}`; }).join('');
const wheel = (x, y) => `<circle cx="${x}" cy="${y}" r="27" fill="#0b0d10" stroke="#2c333b" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="23.5" fill="none" stroke="#ff1e38" stroke-opacity=".75" stroke-width="1.4" stroke-dasharray="26 11"/>
  <circle cx="${x}" cy="${y}" r="18.5" fill="#1a1f25" stroke="#8a95a1" stroke-width="1.8"/><path d="${spokes(x, y)}" stroke="#aeb8c2" stroke-width="2.2" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="4" fill="#d5dce2"/>`;
export function carArt(cls = '') {
  const id = `ca${++uid}`;
  return `<svg class="car-art ${cls}" viewBox="0 0 400 134" aria-hidden="true">
    <defs><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6d7985"/><stop offset=".34" stop-color="#3a434d"/><stop offset=".62" stop-color="#20262d"/><stop offset="1" stop-color="#101317"/></linearGradient>
      <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0e2c36"/><stop offset=".5" stop-color="#0b1318"/><stop offset="1" stop-color="#1d5563"/></linearGradient>
      <linearGradient id="${id}l" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#00e5ff" stop-opacity="0"/><stop offset=".45" stop-color="#bff7ff"/><stop offset="1" stop-color="#00e5ff" stop-opacity=".15"/></linearGradient>
      <radialGradient id="${id}s"><stop offset="0" stop-color="#000" stop-opacity=".6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <clipPath id="${id}c"><path d="M28 106L22 90C20 78 22 68 31 62L52 57C74 55 94 50 114 42C138 28 162 22 190 22C216 22 236 32 256 47C292 51 330 58 352 68C367 75 374 86 376 106L338 106A34 34 0 1 0 274 106L124 106A34 34 0 1 0 60 106Z"/></clipPath></defs>
    <ellipse cx="200" cy="122" rx="190" ry="10" fill="url(#${id}s)"/>
    <path d="M42 33L52 58M50 32L61 57" stroke="#59636e" stroke-width="3"/><path d="M12 27L60 23C64 23 65 28 61 29L14 34Z" fill="#39424b" stroke="#7b8792" stroke-width="1"/><path d="M8 21L19 20 20 40 9 41Z" fill="#2a3138" stroke="#6b7681" stroke-width="1"/>
    <path d="M60 106A34 34 0 1 1 124 106ZM274 106A34 34 0 1 1 338 106Z" fill="#07090b"/>
    <g clip-path="url(#${id}c)"><rect width="400" height="134" fill="url(#${id}b)"/>
      <path d="M150 112L186 50H203L167 112Z" fill="#ff1e38"/><path d="M174 112L210 50H219L183 112Z" fill="#f1f4f6"/><path d="M190 112L226 50H231L195 112Z" fill="#00e5ff"/>
      <path d="M20 84C120 76 250 74 376 86V106H20Z" fill="#000" fill-opacity=".34"/></g>
    <path d="M122 47C144 34 164 28 189 28C209 28 224 35 243 48L204 51 128 54Z" fill="url(#${id}g)" stroke="#0a0d10" stroke-width="1.5"/><path d="M180 28.5L176 52" stroke="#2c343c" stroke-width="4"/>
    <path d="M130 56C128 74 130 88 136 100M246 51C252 66 252 84 244 100M136 100H244" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="1.3"/>
    <path d="M31 62L52 57C74 55 94 50 114 42C138 28 162 22 190 22C216 22 236 32 256 47C292 51 330 58 352 68" fill="none" stroke="url(#${id}l)" stroke-width="2.2"/>
    <path d="M338 66L356 73 359 79 342 75Z" fill="#dffbff"/><path d="M23 74L34 71 34 77 22 80Z" fill="#ff2d42"/>
    <path d="M126 109H272M340 108H386" stroke="#46505a" stroke-width="4" stroke-linecap="round"/>
    ${wheel(92, 95)}${wheel(306, 95)}</svg>`;
}
/** Cars the game has no picture of (some mods): the drawn car takes the place of the missing picture. Called once by app.js. */
export function bindCarFallback() {
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img?.tagName !== 'IMG' || !img.getAttribute('src')?.startsWith('/api/cars/thumb') || !img.matches('.car-card .img > img, .mini .img > img, .pick-media > img')) return;
    img.insertAdjacentHTML('afterend', carArt('stand-in')); img.remove();
  }, true);
}

// ---------------------------------------------------------------- achievements: a wheel. The tyre fills up as you get closer
const METALS = [['#f0b27c', '#8a4f27', '#3b1d0a'], ['#f3f6f9', '#8b96a3', '#22282f'], ['#ffe382', '#b77d0c', '#3d2700'], ['#d6faff', '#3799ad', '#05303a'], ['#d9b8ff', '#7238cf', '#230a4a']]; // bronze, silver, gold, platinum, purple
// one per ladder (src/achievements.js LADDERS: the id before the number)
const LADDER_ICON = {
  laps: '<path d="M6 21V4M6 4.5h12l-2.6 4 2.6 4H6"/>',
  valid: '<path d="M5 12.5l5 5L19.5 7"/>',
  km: '<path d="M8.5 3 4 21M15.5 3 20 21M12 4v3M12 10.5v3M12 17v3"/>',
  tracks: '<path d="M6 19c-3-4 0-7.5 3.5-7.5h5c3.5 0 4.5-3.5 2.5-6S10.5 3 9 6"/><circle cx="17" cy="19" r="2"/>',
  cars: '<path d="M3 15.5v-3l2.200-4.800A2 2 0 0 1 7 6.5h10a2 2 0 0 1 1.800 1.200L21 12.5v3z"/><path d="M3.5 12h17"/><circle cx="7.200" cy="16.5" r="1.900"/><circle cx="16.800" cy="16.5" r="1.900"/>',
  days: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3v4M15.5 3v4M8.5 14.5l2.5 2.5 4.5-4.5"/>',
  pbs: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5 15 9.5M9.5 2.5h5M12 2.5V6"/>',
  streak: '<path d="M12 3l7.5 2.800v5.700c0 4.5-3 7.800-7.5 9.5-4.5-1.700-7.5-5-7.5-9.5V5.800z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  stint: '<path d="M19.5 14.5A8 8 0 1 1 10 4.200a6.5 6.5 0 0 0 9.5 10.300z"/>',
  consistency: '<path d="M8.5 3.5h7L19 20.5H5z"/><path d="M12 16.5 17.5 6M6.5 15.5h11"/>',
  goals: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
  challenges: '<path d="M13.5 2.5 5.5 13.5h6l-1 8 8-11h-6z"/>',
  weekends: '<path d="M7.5 3.5h9V9a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 5H4a3.5 3.5 0 0 0 3.700 4.5M16.5 5H20a3.5 3.5 0 0 1-3.700 4.5M12 13.5V17M8.5 20.5h7M9.5 20.5V17h5v3.5"/>',
};
/** a: an achievement of /api/development ({id, tier, need, have, unlockedAt}). Its metal is how far up its ladder it is. */
export function medalSvg({ id: ladder, tier = 0, need = 1, have = 0, unlockedAt = null }) {
  const id = `md${++uid}`, [hi, lo, ink] = METALS[Math.min(tier, METALS.length - 1)], C = 2 * Math.PI * 27.5;
  const icon = LADDER_ICON[ladder.replace(/-\d+$/, '')] || LADDER_ICON.laps;
  const lugs = Array.from({ length: 12 }, (_, k) => { const a = (k * Math.PI) / 6; return `M${f1(32 + 20.5 * Math.cos(a))} ${f1(32 + 20.5 * Math.sin(a))}L${f1(32 + 23 * Math.cos(a))} ${f1(32 + 23 * Math.sin(a))}`; }).join('');
  if (!unlockedAt) return `<svg class="medal" viewBox="0 0 64 64" aria-hidden="true"><circle class="md-tyre" cx="32" cy="32" r="27.5"/>
    ${have > 0 ? `<circle class="md-on" cx="32" cy="32" r="27.5" stroke-dasharray="${f1(C * clamp(have / need, 0.02, 1))} ${f1(C)}" transform="rotate(-90 32 32)"/>` : ''}
    <circle class="md-face" cx="32" cy="32" r="20.5"/><g class="md-icon" transform="translate(20 20)">${icon}</g></svg>`;
  return `<svg class="medal got" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${id}" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset="1" stop-color="${lo}"/></linearGradient></defs>
    <circle cx="32" cy="32" r="31" fill="#0c0e11"/><circle cx="32" cy="32" r="27.5" fill="none" stroke="url(#${id})" stroke-width="2.5" stroke-dasharray="30 13.2" transform="rotate(-125 32 32)"/>
    <circle cx="32" cy="32" r="23.5" fill="url(#${id})"/><path d="${lugs}" stroke="${ink}" stroke-opacity=".55" stroke-width="1.6"/><circle cx="32" cy="32" r="18.5" fill="none" stroke="#fff" stroke-opacity=".45"/>
    <g class="md-icon" style="stroke:${ink}" transform="translate(20 20)">${icon}</g></svg>`;
}

// ---------------------------------------------------------------- data graphics for the stat tiles (the number is the tile's own text)
/** A rev counter for a value from 0 to 100. */
export function gaugeSvg(value) {
  const v = clamp(Number(value) || 0, 0, 100), R = 26, arc = (4 / 3) * Math.PI * R; // 240 degrees
  const pt = (share, r) => { const a = ((150 + 240 * share) * Math.PI) / 180; return `${f1(32 + r * Math.cos(a))} ${f1(34 + r * Math.sin(a))}`; };
  const path = `M${pt(0, R)}A${R} ${R} 0 1 1 ${pt(1, R)}`;
  return `<svg class="gauge" viewBox="0 0 64 54" aria-hidden="true"><path class="ga-bg" d="${path}"/>${v ? `<path class="ga-on" d="${path}" stroke-dasharray="${f1((arc * v) / 100)} ${f1(arc * 2)}"/>` : ''}
    <path class="ga-tick" d="${Array.from({ length: 9 }, (_, k) => `M${pt(k / 8, 18)}L${pt(k / 8, k % 4 ? 20 : 21.5)}`).join('')}"/><path class="ga-needle" d="M${pt(v / 100, 17)}L32 34"/><circle class="ga-hub" cx="32" cy="34" r="3"/></svg>`;
}
/** Laps per day. days: [{day, laps}], oldest first, today last. */
export function dayBars(days) {
  if (!days?.some((d) => d.laps)) return '';
  const top = Math.max(...days.map((d) => d.laps)), w = 8, gap = 3, H = 44;
  const name = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return `<svg class="day-bars" viewBox="0 0 ${days.length * (w + gap) - gap} ${H}" aria-hidden="true">${days.map((d, i) => {
    const h = d.laps ? Math.max(4, (d.laps / top) * H) : 2, x = i * (w + gap), r = Math.min(3, h / 2);
    return `<g><title>${esc(name(d.day))}: ${d.laps} lap${d.laps === 1 ? '' : 's'}</title><rect x="${x - gap / 2}" width="${w + gap}" height="${H}" fill="transparent"/>
      <path class="${d.laps ? 'on' : 'none'}" d="M${x} ${H}V${f1(H - h + r)}Q${x} ${f1(H - h)} ${x + r} ${f1(H - h)}H${x + w - r}Q${x + w} ${f1(H - h)} ${x + w} ${f1(H - h + r)}V${H}Z"/></g>`;
  }).join('')}</svg>`;
}

// ---------------------------------------------------------------- Race: a picture of each session type
// a race car from above, nose to the right, 40 x 18: wheels, body, rear wing, cabin
const topCar = (x, y, cls = '') => `<g class="mt-car ${cls}" transform="translate(${x} ${y})"><path class="mt-tyre" d="M5 0H13V4H5ZM5 14H13V18H5ZM26 0H34V4H26ZM26 14H34V18H26Z"/>
  <path d="M3 3H16C20 3 22 2 26 2H32C37 2 40 6 40 9S37 16 32 16H26C22 16 20 15 16 15H3Z"/><path d="M0 1H3.5V17H0Z"/><path class="mt-glass" d="M25 4.5C27.5 7 27.5 11 25 13.5L21.5 12V6ZM19.5 5.5V12.5H11L9.5 11V7L11 5.5Z"/></g>`;
const slot = (x, y) => `<path class="mt-slot" d="M${x + 38} ${y - 2}H${x + 45}V${y + 20}H${x + 38}"/>`;
export function modeArt(id, { ai = false, weekend = false } = {}) {
  let art;
  if (weekend) art = '<path class="mt-step" d="M10 47V32H42V47"/><path class="mt-step on" d="M44 47V18H76V47"/><path class="mt-step" d="M78 47V37H110V47"/><g class="mt-num"><text x="26" y="28">2</text><text x="60" y="14" class="on">1</text><text x="94" y="33">3</text></g>';
  else if (ai) art = [[70, 2, 'on'], [36, 28], [2, 2]].map(([x, y, c]) => slot(x, y) + topCar(x, y, c)).join('');
  else art = `<path class="mt-line" d="M0 44C30 44 36 18 70 18"/>${topCar(74, 9, 'on')}`;
  return `<svg class="mode-art" viewBox="0 0 120 50" aria-hidden="true" data-art="${esc(id)}">${art}</svg>`;
}
export const DICE = '<svg class="btn-ic" viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="3.5"/><g fill="currentColor" stroke="none"><circle cx="7" cy="7" r="1.3"/><circle cx="13" cy="7" r="1.3"/><circle cx="10" cy="10" r="1.3"/><circle cx="7" cy="13" r="1.3"/><circle cx="13" cy="13" r="1.3"/></g></svg>';

// ---------------------------------------------------------------- empty pages: the road into a corner, waiting for a lap
export function roadArt() {
  // t = 0 at the bottom edge, 1 at the horizon; everything shrinks towards it like the real thing
  const H = 170, sky = 34, pts = (side, extra = 0) => Array.from({ length: 41 }, (_, k) => {
    const t = k / 40, z = 1 / (1 + 9 * t), y = sky + (H - sky) * ((z - 0.1) / 0.9), c = 300 + 150 * (1 - z) ** 2.6 * 1.5 - 90 * Math.sin(Math.PI * t) * (1 - t);
    return [f1(c + side * (190 + extra) * z), f1(y)];
  });
  const join = (a, b) => `M${a.map((p) => p.join(' ')).join('L')}L${[...b].reverse().map((p) => p.join(' ')).join('L')}Z`;
  const L = pts(-1), R = pts(1), kerb = (inner, outer) => inner.slice(1).map((p, i) => `<path d="M${inner[i].join(' ')}L${p.join(' ')}L${outer[i + 1].join(' ')}L${outer[i].join(' ')}Z" style="fill:var(--kerb-${i % 2 ? 'w' : 'r'})"/>`).join('');
  // the racing line: in from the outside, clip the inside kerb where the road is at its tightest, then let it run out
  const tight = R.reduce((m, p, k) => (p[0] < R[m][0] ? k : m), 0), ease = (v) => v * v * (3 - 2 * v);
  const line = pts(0).map(([x, y], k) => [f1(x + (158 / (1 + 9 * (k / 40))) * (k <= tight ? -0.75 + 1.6 * ease(k / tight) : 0.85 - 0.5 * ease((k - tight) / (40 - tight)))), y]);
  const id = `ra${++uid}`;
  return `<svg class="road-art" viewBox="0 0 600 ${H}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a424c"/><stop offset="1" stop-color="#1a1e24"/></linearGradient></defs>
    <path d="${join(L, R)}" fill="url(#${id})"/>${kerb(L, pts(-1, 26))}${kerb(R, pts(1, 26))}
    <path class="ra-line" d="${smooth(line)}" pathLength="1"/></svg>`;
}
