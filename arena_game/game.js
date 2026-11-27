"use strict";
// Vault Breach: an original tactical arena shooter. Canvas ray-caster, no external assets or libraries.
const $ = id => document.getElementById(id);
const view = $("view"), ctx = view.getContext("2d"), radar = $("radar").getContext("2d");
const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), rand = (a, b) => a + Math.random() * (b - a);

/* ---------- settings ---------- */
const DEFAULTS = { mode: 0, enemies: 20, diff: 1, wins: 5, mouse: 12, stick: 24, dead: 14, assist: 1, invert: 0, rumble: 1, fov: 78, quality: 720, cross: "#4dff6a", csize: 7, vol: 50 };
let cfg = { ...DEFAULTS };
try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem("vaultbreach") || "{}") }; } catch (e) { /* storage unavailable */ }
cfg.map = Number(cfg.map) || 0; // picked with the map cards, not a form field
for (const key of Object.keys(DEFAULTS)) {
  const el = $("set-" + key), out = el.nextElementSibling;
  el.value = cfg[key];
  const show = () => { if (out && out.tagName === "OUTPUT") out.textContent = el.value; };
  show();
  el.addEventListener("input", () => {
    cfg[key] = key === "cross" ? el.value : Number(el.value);
    show();
    save();
    if (key === "quality") resize();
    if (key === "mode") modeInfo();
  });
}

function save() { try { localStorage.setItem("vaultbreach", JSON.stringify(cfg)); } catch (e) { /* ignore */ } }

/* ---------- career records (kept in this browser) ---------- */
const BLANK = { matches: 0, won: 0, kills: 0, heads: 0, shots: 0, hits: 0, wave: 0, streak: 0 };
let career = { ...BLANK, maps: {} };
try { career = { ...career, ...JSON.parse(localStorage.getItem("vaultbreach.career") || "{}") }; } catch (e) { /* storage unavailable */ }
const ratio = (a, b) => b ? (100 * a / b).toFixed(2) + "%" : "-";
function saveCareer() { try { localStorage.setItem("vaultbreach.career", JSON.stringify(career)); } catch (e) { /* ignore */ } }
const table = rows => rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("");

/* ---------- sound (synthesised) ---------- */
let audio = null, noiseBuf = null;
function initAudio() {
  if (audio) { audio.resume(); return; }
  audio = new AudioContext();
  noiseBuf = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function noise(dur, freq, gain) {
  if (!audio || !cfg.vol) return;
  const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(), t = audio.currentTime;
  s.buffer = noiseBuf; f.type = "lowpass"; f.frequency.value = freq;
  g.gain.setValueAtTime(gain * cfg.vol / 100, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(audio.destination); s.start(t, Math.random() * .4, dur);
}
function tone(freq, dur, gain = .15, type = "square") {
  if (!audio || !cfg.vol) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(gain * cfg.vol / 100, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
}

/* ---------- weapons and shop ---------- */
const GUNS = {
  sidearm: { name: "Sidearm", price: 0, slot: 2, dmg: 26, rate: .22, mag: 12, reserve: 60, reload: 1.2, spread: .010, kick: .018, pellets: 1, auto: false, snd: 2200 },
  hornet: { name: "Hornet SMG", price: 1300, slot: 1, dmg: 22, rate: .075, mag: 30, reserve: 150, reload: 1.8, spread: .022, kick: .012, pellets: 1, auto: true, snd: 2800 },
  breaker: { name: "Breaker shotgun", price: 1700, slot: 1, dmg: 15, rate: .75, mag: 7, reserve: 35, reload: 2.4, spread: .075, kick: .06, pellets: 9, auto: false, snd: 900 },
  ranger: { name: "Ranger rifle", price: 2800, slot: 1, dmg: 34, rate: .105, mag: 30, reserve: 120, reload: 2.2, spread: .009, kick: .019, pellets: 1, auto: true, snd: 1700 },
  longbow: { name: "Longbow marksman", price: 4200, slot: 1, dmg: 110, rate: 1.15, mag: 5, reserve: 30, reload: 2.8, spread: .001, kick: .08, pellets: 1, auto: false, snd: 700, zoom: 3 },
};
const SHOP = [
  ...Object.keys(GUNS).filter(k => k !== "sidearm").map(k => ({ id: k, name: GUNS[k].name, price: GUNS[k].price, info: `${GUNS[k].dmg}${GUNS[k].pellets > 1 ? " × " + GUNS[k].pellets : ""} damage · ${GUNS[k].mag} rounds` })),
  { id: "armor", name: "Body armour", price: 650, info: "Absorbs half of incoming damage" },
  { id: "med", name: "Medical kit", price: 400, info: "Restore full health" },
  { id: "grenade", name: "Frag grenade", price: 300, info: "Carry up to 3" },
  { id: "ammo", name: "Ammunition", price: 250, info: "Refill all weapons" },
  { id: "kit", name: "Defuse kit", price: 400, info: "Defuse twice as fast" },
];

/* ---------- maps (all original): [x, y, width, height, wall style], style 4 = crate ---------- */
const crates = list => list.map(([x, y]) => [x, y, 1, 1, 4]);
/* a symmetric map: rectangles and crates are drawn for the left half and reflected to the right */
function mirrored(name, info, rects, boxes, sites) {
  const all = [...rects, ...crates(boxes)];
  return { name, info, sites, rects: all.flatMap(([x, y, w, h, t]) => [[x, y, w, h, t], [36 - x - w, y, w, h, t]]) };
}
const MAPS = [
  { name: "Vault", info: "Side halls, a central spine and crates",
    rects: [[7, 4, 2, 8, 2], [7, 16, 2, 8, 2], [27, 4, 2, 8, 2], [27, 16, 2, 8, 2], [13, 8, 4, 2, 3], [19, 8, 4, 2, 3],
            [13, 18, 4, 2, 3], [19, 18, 4, 2, 3], [17, 12, 2, 4, 1], [9, 7, 2, 1, 2], [25, 20, 2, 1, 2], [25, 7, 2, 1, 2], [9, 20, 2, 1, 2],
            ...crates([[4, 8], [4, 19], [31, 8], [31, 19], [12, 4], [23, 23], [23, 4], [12, 23], [11, 13], [24, 14], [16, 4], [19, 23]])],
    sites: [["A", 31.5, 4.5], ["B", 4.5, 23.5]] },
  { name: "Depot", info: "Open yard with container rows",
    rects: [[5, 5, 6, 2, 2], [15, 5, 6, 2, 3], [25, 5, 6, 2, 2], [5, 12, 2, 5, 3], [11, 11, 5, 2, 2], [20, 11, 5, 2, 2], [29, 12, 2, 5, 3],
            [11, 16, 5, 2, 3], [20, 16, 5, 2, 3], [5, 21, 7, 2, 2], [24, 21, 7, 2, 2],
            ...crates([[17, 13], [18, 14], [3, 3], [32, 3], [14, 22], [21, 22], [8, 9], [27, 9], [8, 18], [27, 18], [18, 3], [17, 19]])],
    sites: [["A", 32.5, 24.5], ["B", 3.5, 24.5]] },
  { name: "Crossroads", info: "Four blocks around two wide streets",
    rects: [[4, 4, 11, 3, 1], [4, 7, 3, 4, 1], [21, 4, 11, 3, 1], [29, 7, 3, 4, 1], [4, 21, 11, 3, 1], [4, 17, 3, 4, 1],
            [21, 21, 11, 3, 1], [29, 17, 3, 4, 1], [10, 10, 5, 3, 2], [21, 10, 5, 3, 2], [10, 15, 5, 3, 3], [21, 15, 5, 3, 3],
            ...crates([[17, 6], [18, 11], [17, 16], [2, 14], [33, 13], [8, 13], [27, 14], [15, 23], [20, 2]])],
    sites: [["A", 8.5, 8.5], ["B", 27.5, 19.5]] },
  { name: "Labyrinth", info: "Tight corridors, close combat",
    rects: [[3, 3, 1, 9, 1], [3, 16, 1, 9, 1], [7, 1, 1, 7, 2], [7, 10, 1, 8, 2], [7, 20, 1, 5, 2], [11, 4, 1, 9, 1], [11, 15, 1, 9, 1],
            [15, 1, 1, 6, 2], [15, 9, 1, 10, 2], [20, 1, 1, 6, 2], [20, 9, 1, 10, 2], [24, 4, 1, 9, 1], [24, 15, 1, 9, 1],
            [28, 1, 1, 7, 2], [28, 10, 1, 8, 2], [28, 20, 1, 5, 2], [32, 3, 1, 9, 1], [32, 16, 1, 9, 1], [16, 12, 4, 1, 3], [16, 21, 4, 1, 3]],
    sites: [["A", 30.5, 2.5], ["B", 5.5, 2.5]] },
  mirrored("Foundry", "Pillar hall with cover everywhere", [[4, 4, 3, 2, 2], [11, 4, 3, 2, 3], [4, 10, 3, 2, 3], [11, 10, 3, 2, 2], [4, 16, 3, 2, 2], [11, 16, 3, 2, 3], [17, 7, 1, 3, 1], [17, 15, 1, 3, 1]],
    [[8, 7], [2, 13], [15, 13], [8, 20], [16, 2]], [["A", 32.5, 2.5], ["B", 3.5, 2.5]]),
  mirrored("Bunker", "Nine rooms joined by doorways", [[1, 9, 4, 1, 1], [7, 9, 9, 1, 1], [1, 18, 4, 1, 1], [7, 18, 9, 1, 1], [12, 1, 1, 3, 2], [12, 6, 1, 3, 2], [12, 10, 1, 3, 2], [12, 15, 1, 3, 2], [12, 19, 1, 3, 2]],
    [[3, 3], [9, 14], [4, 22], [16, 5], [15, 12]], [["A", 31.5, 3.5], ["B", 4.5, 3.5]]),
  mirrored("Docks", "Long piers and long sight lines", [[4, 4, 2, 14, 2], [10, 8, 2, 12, 3], [15, 3, 2, 10, 2], [14, 17, 4, 1, 3]],
    [[2, 21], [7, 6], [8, 23], [13, 5], [13, 22], [7, 14]], [["A", 31.5, 2.5], ["B", 2.5, 2.5]]),
  mirrored("Temple", "A walled sanctum with four gates", [[8, 5, 8, 1, 1], [8, 19, 8, 1, 1], [8, 6, 1, 5, 1], [8, 14, 1, 5, 1], [13, 9, 2, 2, 2], [13, 14, 2, 2, 2], [17, 11, 1, 3, 3], [3, 11, 2, 3, 2]],
    [[4, 3], [4, 22], [11, 22], [17, 2], [11, 12]], [["A", 23.5, 12.5], ["B", 12.5, 12.5]]),
  mirrored("Citadel", "Four forts around an open court", [[4, 4, 8, 1, 2], [4, 5, 1, 5, 2], [11, 5, 1, 2, 2], [4, 20, 8, 1, 3], [4, 15, 1, 5, 3], [11, 18, 1, 2, 3], [15, 12, 3, 2, 1]],
    [[8, 12], [14, 6], [14, 18], [2, 13], [17, 3]], [["A", 28.5, 7.5], ["B", 7.5, 7.5]]),
  mirrored("Trenches", "Staggered walls: advance gap by gap", [[4, 5, 12, 1, 3], [1, 10, 8, 1, 2], [12, 10, 6, 1, 2], [4, 15, 12, 1, 3], [1, 20, 8, 1, 2], [12, 20, 6, 1, 2]],
    [[10, 3], [6, 8], [17, 13], [9, 18], [2, 13]], [["A", 32.5, 2.5], ["B", 3.5, 2.5]]),
  { name: "Pinwheel", info: "Four spinning arms around a hub", sites: [["A", 32.5, 2.5], ["B", 3.5, 2.5]],
    rects: [[17, 3, 2, 8, 1], [22, 12, 9, 2, 2], [17, 16, 2, 6, 1], [5, 12, 9, 2, 2], [6, 5, 5, 3, 3], [26, 5, 3, 5, 3], [24, 19, 6, 3, 3], [6, 17, 3, 5, 3],
      ...crates([[14, 8], [22, 8], [13, 17], [22, 17], [2, 9], [33, 16], [12, 2], [23, 3]])] },
];
const W = 36, H = 28, SPAWN = { x: 18, y: 25.5 };
const RANDOM = MAPS.length, RANDOM_INFO = "A new symmetric layout every match"; // one extra choice
/* random layout: mirrored blocks; pockets the player cannot reach are filled in */
function randomMap() {
  for (;;) {
    const rects = [];
    for (let i = 0; i < 16; i++) {
      const long = Math.random() < .5, w = long ? 2 + Math.random() * 6 | 0 : 1 + Math.random() * 2 | 0, h = long ? 1 + Math.random() * 2 | 0 : 2 + Math.random() * 5 | 0;
      const x = 2 + Math.random() * (16 - w) | 0, y = 2 + Math.random() * (20 - h) | 0, t = 1 + Math.random() * 3 | 0;
      rects.push([x, y, w, h, t], [36 - x - w, y, w, h, t]);
    }
    const g = paint(rects), f = field(SPAWN.x, SPAWN.y, g), far = [];
    let open = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (g[y][x]) continue;
      if (f[y][x] < 0) rects.push([x, y, 1, 1, 1]); else { open++; if (y < 12) far.push([x + .5, y + .5]); }
    }
    const a = far.filter(([x]) => x > 24), b = far.filter(([x]) => x < 12);
    if (open < 560 || !a.length || !b.length) continue;
    const pick = list => list[Math.random() * list.length | 0];
    return { name: "Random", rects, sites: [["A", ...pick(a)], ["B", ...pick(b)]] };
  }
}
let grid, sites;
function paint(rects) {
  const g = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => (x === 0 || y === 0 || x === W - 1 || y === H - 1) ? 1 : 0));
  for (const [x, y, w, h, t] of rects) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[j][i] = t;
  return g;
}
function buildMap() {
  const map = cfg.map === RANDOM ? randomMap() : MAPS[cfg.map] || MAPS[0];
  grid = paint(map.rects);
  sites = map.sites.map(([name, x, y]) => ({ name, x, y }));
  return map.name;
}
const solid = (x, y) => { const r = grid[y | 0]; return !r || r[x | 0] !== 0; };
function move(e, dx, dy, r = .22) {
  if (!solid(e.x + dx + Math.sign(dx) * r, e.y - r * .8) && !solid(e.x + dx + Math.sign(dx) * r, e.y + r * .8)) e.x += dx;
  if (!solid(e.x - r * .8, e.y + dy + Math.sign(dy) * r) && !solid(e.x + r * .8, e.y + dy + Math.sign(dy) * r)) e.y += dy;
}
function cast(px, py, ang) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let mx = px | 0, my = py | 0;
  const sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1, ax = Math.abs(1 / (dx || 1e-9)), ay = Math.abs(1 / (dy || 1e-9));
  let tx = (dx < 0 ? px - mx : mx + 1 - px) * ax, ty = (dy < 0 ? py - my : my + 1 - py) * ay, side = 0, d = 0;
  for (let i = 0; i < 90; i++) {
    if (tx < ty) { d = tx; tx += ax; mx += sx; side = 0; } else { d = ty; ty += ay; my += sy; side = 1; }
    if (grid[my][mx]) break;
  }
  let u = side ? px + dx * d : py + dy * d;
  return { d, side, type: grid[my][mx], u: u - Math.floor(u) };
}
const visible = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y); return cast(a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x)).d > d; };
// distance field towards a target, used by the enemies to navigate
function field(tx, ty, g = grid) {
  const f = Array.from({ length: H }, () => new Int16Array(W).fill(-1)), q = [[tx | 0, ty | 0]];
  f[ty | 0][tx | 0] = 0;
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [i2, j2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + i2, ny = y + j2;
      if (g[ny] && g[ny][nx] === 0 && f[ny][nx] < 0) { f[ny][nx] = f[y][x] + 1; q.push([nx, ny]); }
    }
  }
  return f;
}

/* ---------- textures and enemy art ---------- */
function makeCanvas(w, h, paint) { const c = document.createElement("canvas"); c.width = w; c.height = h; paint(c.getContext("2d")); return c; }
function wallTexture(base, line, style) {
  return makeCanvas(128, 128, g => {
    g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? "0,0,0" : "255,255,255"},${Math.random() * .08})`; g.fillRect(Math.random() * 128, Math.random() * 128, 3, 3); }
    g.strokeStyle = line; g.lineWidth = 3;
    if (style === 0) for (let y = 0; y < 128; y += 32) { g.strokeRect(-2, y, 132, 32); for (let x = (y / 32 % 2) * 32; x < 128; x += 64) g.strokeRect(x, y, 1, 32); }
    if (style === 1) { g.strokeRect(6, 6, 116, 116); g.strokeRect(14, 14, 100, 100); g.fillStyle = "#ffb23f"; g.fillRect(14, 92, 100, 7); }
    if (style === 2) for (let x = 0; x <= 128; x += 21) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
    if (style === 3) { g.lineWidth = 8; g.strokeRect(4, 4, 120, 120); g.beginPath(); g.moveTo(8, 8); g.lineTo(120, 120); g.moveTo(120, 8); g.lineTo(8, 120); g.stroke(); }
  });
}
const TEX = [null, wallTexture("#6d7683", "#3b424c", 0), wallTexture("#4b6076", "#27384a", 1), wallTexture("#7c6a55", "#4a3d2f", 2), wallTexture("#8d6a34", "#4f3712", 3)];
const KINDS = {
  scout: { hp: 60, speed: 2.7, dmg: 6, rate: .55, range: 9, color: "#c9572f", scale: .9, reward: 250 },
  trooper: { hp: 100, speed: 1.9, dmg: 10, rate: .8, range: 13, color: "#3f7fb5", scale: 1, reward: 300 },
  heavy: { hp: 230, speed: 1.15, dmg: 14, rate: .45, range: 10, color: "#7d4fa6", scale: 1.18, reward: 600 },
  marksman: { hp: 80, speed: 1.5, dmg: 30, rate: 2.2, range: 24, color: "#3f9c63", scale: 1, reward: 400 },
};
const ART = {};
for (const [name, k] of Object.entries(KINDS)) {
  ART[name] = [0, 1, 2, 3].map(frame => makeCanvas(128, 192, g => {
    const box = (x, y, w, h, c, r = 8) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
    if (frame === 3) { box(8, 168, 112, 20, "#2a1515"); box(24, 158, 70, 18, k.color); return; }
    const step = frame === 1 ? 10 : 0, wide = name === "heavy" ? 10 : 0;
    box(36 - wide, 120, 24, 66 - step, "#1d242c"); box(68 + wide, 120, 24, 56 + step, "#1d242c");
    box(26 - wide, 56, 76 + wide * 2, 74, k.color, 16); box(40, 66, 48, 54, "#222b35");
    box(8 - wide, 60, 20, 58, k.color); box(100 + wide, 60, 20, 58, k.color);
    box(42, 10, 44, 46, "#2b343f", 18); box(48, 26, 32, 9, frame === 2 ? "#fff3a0" : "#ff4d4d", 4);
    box(50, 90, name === "marksman" ? 74 : 54, 13, "#0c1014", 3);
    if (frame === 2) { g.fillStyle = "#ffd84d"; g.beginPath(); g.arc(name === "marksman" ? 124 : 108, 96, 15, 0, TAU); g.fill(); }
  }));
}

/* ---------- state ---------- */
let S = null, state = "menu", returnTo = "menu", bigMap = false;
const keys = {}, mouse = { fire: false, aim: false };
function newMatch() {
  record(false);
  const name = buildMap();
  S = { map: name, survival: cfg.mode === 1, round: 0, won: 0, lost: 0, money: 800, kills: 0, heads: 0, shots: 0, hits: 0, damage: 0, streak: 0, best: 0, last: -9, clock: 0, saved: false, items: [],
        p: { ...SPAWN, a: -Math.PI / 2, pitch: 0, hp: 100, armor: 0, kit: false, nades: 1, guns: { 2: gun("sidearm") }, slot: 2 } };
  bigMap = false;
  $("feed").replaceChildren();
  nextRound();
}
const gun = id => ({ id, mag: GUNS[id].mag, reserve: GUNS[id].reserve });
function nextRound() {
  const p = S.p;
  S.round++;
  const keep = S.survival && S.round > 1; // survival: stay where you are and recover a little between waves
  Object.assign(p, { cool: 0, reload: 0, recoil: 0, bob: 0, crouch: 0, aim: 0, speed: 0 });
  if (keep) p.hp = Math.min(100, p.hp + 35); else Object.assign(p, { ...SPAWN, a: -Math.PI / 2, pitch: 0, hp: 100 });
  const site = S.survival ? null : sites[S.round % 2];
  Object.assign(S, { time: 150, freeze: keep ? 8 : 4, end: 0, enemies: [], items: keep ? S.items : [], fx: [], nade: [], defuse: 0, bomb: site && { ...site }, flash: 0, hitmark: 0, hurt: null, beep: 0, pathT: 0 });
  paths = null;
  const count = S.survival ? Math.min(60, 6 + S.round * 3) : cfg.enemies;
  const reach = field(p.x, p.y), free = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (reach[y][x] >= 0 && Math.hypot(x + .5 - p.x, y + .5 - p.y) > 12) free.push([x + .5, y + .5]);
  for (let i = 0; i < count; i++) {
    const r = Math.random(), tough = S.survival ? Math.min(.2, S.round * .015) : 0;
    const kind = r < .3 - tough ? "scout" : r < .72 - tough ? "trooper" : r < .86 - tough / 2 ? "marksman" : "heavy";
    const guard = !!site && i < Math.ceil(count / 4);
    const near = guard ? free.filter(([x, y]) => Math.hypot(x - site.x, y - site.y) < 7) : free;
    const pool = near.length ? near : free, [x, y] = pool[Math.random() * pool.length | 0];
    S.enemies.push({ kind, x, y, hp: KINDS[kind].hp, cool: rand(1, 2), alert: false, guard, anim: rand(0, 1), shoot: 0, strafe: rand(-1, 1), reach: 0 });
  }
  say(S.survival ? `Wave ${S.round}: ${count} hostiles incoming. Press B to buy.` : `Round ${S.round}: charge planted at site ${site.name}. Press B to buy.`, 4);
}

/* ---------- messages ---------- */
let msgTimer = 0;
function say(text, secs = 2) { $("msg").textContent = text; msgTimer = secs; }
function feed(text) { const d = document.createElement("div"); d.textContent = text; $("feed").prepend(d); setTimeout(() => d.remove(), 4000); while ($("feed").children.length > 5) $("feed").lastChild.remove(); }

/* ---------- screens and menu navigation ---------- */
function show(name) {
  for (const s of document.querySelectorAll(".screen")) s.classList.toggle("on", s.id === name);
  state = name || "play";
  $("hud").style.display = S && state !== "menu" ? "block" : "none";
  focusIndex = 0;
  if (state === "play") { const lock = view.requestPointerLock?.(); lock?.catch?.(() => {}); }
  else if (document.pointerLockElement) document.exitPointerLock();
  highlight();
}
function act(name) {
  initAudio(); tone(520, .06, .08);
  if (name === "start") { newMatch(); show(""); }
  if (name === "resume") show("");
  if (name === "quit") { record(false); S = null; show("menu"); }
  if (name === "reset") { career = { ...BLANK, maps: {} }; saveCareer(); drawRecords(); }
}
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) { if (state === "play" && !document.pointerLockElement) view.requestPointerLock?.()?.catch?.(() => {}); return; }
  if (b.dataset.act) act(b.dataset.act);
  if (b.dataset.go) { if (b.dataset.go === "back") show(returnTo); else { returnTo = state; if (b.dataset.go === "records") drawRecords(); show(b.dataset.go); } }
  if (b.dataset.map !== undefined) { cfg.map = Number(b.dataset.map); save(); drawMaps(); initAudio(); tone(700, .05, .06); }
});
let focusIndex = 0;
const focusables = () => [...(document.querySelector(".screen.on")?.querySelectorAll("button,input,select") || [])];
function highlight() { document.querySelectorAll(".focus").forEach(e => e.classList.remove("focus")); if (padActive) { const f = focusables()[focusIndex]; if (f) { f.classList.add("focus"); f.scrollIntoView({ block: "nearest" }); } } }
function menuPad(btn) {
  const list = focusables(); if (!list.length) return;
  const el = list[focusIndex];
  if (btn === 12) focusIndex = (focusIndex + list.length - 1) % list.length;
  if (btn === 13) focusIndex = (focusIndex + 1) % list.length;
  if (btn === 14 || btn === 15) {
    const dir = btn === 15 ? 1 : -1;
    if (el.type === "range") { el.value = Number(el.value) + dir * Number(el.step || 1); el.dispatchEvent(new Event("input")); }
    else if (el.tagName === "SELECT") { el.selectedIndex = (el.selectedIndex + dir + el.options.length) % el.options.length; el.dispatchEvent(new Event("input")); }
    else focusIndex = (focusIndex + dir + list.length) % list.length;
  }
  if (btn === 0 && el.tagName === "BUTTON") { el.click(); return; }
  if (btn === 1 || (btn === 9 && state === "pause") || (btn === 3 && state === "buy")) { if (["settings", "controls", "records"].includes(state)) show(returnTo); else if (state === "pause" || state === "buy") show(""); }
  highlight();
}

/* ---------- menu: map cards, mode help, records ---------- */
function preview(canvas, map) {
  const g = canvas.getContext("2d"), s = canvas.width / W;
  g.fillStyle = "#0b1016"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.textAlign = "center";
  if (!map) { g.fillStyle = "#ffb23f"; g.font = "bold 70px Segoe UI"; g.fillText("?", canvas.width / 2, canvas.height / 2 + 24); return; }
  const cells = paint(map.rects), colours = ["", "#8d99a8", "#5d86ab", "#a8895f", "#c9953f"];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (cells[y][x]) { g.fillStyle = colours[cells[y][x]]; g.fillRect(x * s, y * s, s, s); }
  g.fillStyle = "#4dff6a"; g.fillRect(SPAWN.x * s - 4, SPAWN.y * s - 4, 8, 8);
  g.fillStyle = "#ff5244"; g.font = "bold 16px Segoe UI"; for (const [n, x, y] of map.sites) g.fillText(n, x * s, y * s + 6);
}
function drawMaps() {
  const box = $("maps");
  if (!box.children.length) for (let i = 0; i <= RANDOM; i++) {
    const b = document.createElement("button"), c = document.createElement("canvas");
    b.dataset.map = i; b.title = MAPS[i]?.info || RANDOM_INFO; c.width = W * 6; c.height = H * 6;
    preview(c, MAPS[i]); b.append(c, MAPS[i]?.name || "Random"); box.append(b);
  }
  for (const b of box.children) { const on = Number(b.dataset.map) === cfg.map; b.classList.toggle("sel", on); b.setAttribute("aria-pressed", on); }
  $("mapinfo").textContent = MAPS[cfg.map]?.info || RANDOM_INFO;
}
function modeInfo() {
  const survival = cfg.mode === 1;
  $("modeinfo").textContent = survival ? "Hold out against waves that keep growing. You have one life." : "Clear the hostiles or defuse the charge. Earn credits, buy better gear, win the match.";
  for (const el of document.querySelectorAll(".defuse-only")) el.style.display = survival ? "none" : "";
}
function drawRecords() {
  const c = career;
  $("career").innerHTML = table([["Matches finished", c.matches], ["Defuse matches won", c.won], ["Eliminations", c.kills], ["Headshot share", ratio(c.heads, c.kills)], ["Accuracy", `${ratio(c.hits, c.shots)} (${c.hits} of ${c.shots} shots)`], ["Most survival waves cleared", c.wave || "-"], ["Longest kill streak", c.streak || "-"],
    ...Object.entries(c.maps).map(([m, r]) => [`Map: ${m}`, `${r.played} finished · ${r.won} won · waves ${r.wave || "-"}`])]);
}
/* adds a match to the career records, once. A match left early counts its shots, kills and waves only */
function record(finished) {
  if (!S || S.saved) return;
  S.saved = true;
  for (const k of ["kills", "heads", "shots", "hits"]) career[k] += S[k];
  career.streak = Math.max(career.streak, S.best);
  const m = career.maps[S.map] ||= { played: 0, won: 0, wave: 0 };
  if (S.survival) { career.wave = Math.max(career.wave, S.won); m.wave = Math.max(m.wave, S.won); }
  if (finished) { career.matches++; m.played++; if (!S.survival && S.won > S.lost) { career.won++; m.won++; } }
  saveCareer();
}
addEventListener("pagehide", () => record(false));

/* ---------- shop ---------- */
const inSpawn = () => !S.survival && Math.hypot(S.p.x - SPAWN.x, S.p.y - SPAWN.y) < 5;
const canBuy = () => S && !S.end && (S.freeze > 0 || (inSpawn() && S.time > 125));
function openShop() {
  if (!canBuy()) { say("Buying is only possible near the start, early in the round", 2); return; }
  show("buy"); drawShop();
}
function drawShop() {
  $("buymoney").textContent = `$${S.money}`;
  $("buytime").textContent = "Money comes from kills and round results. Weapons are kept until you lose a round.";
  const keep = focusIndex;
  $("shop").replaceChildren(...SHOP.map(item => {
    const b = document.createElement("button");
    b.innerHTML = `${item.name} <span style="float:right;color:#7be08a">$${item.price}</span><small>${item.info}</small>`;
    b.disabled = S.money < item.price || owned(item.id);
    b.onclick = ev => { ev.stopPropagation(); buy(item); drawShop(); };
    return b;
  }));
  focusIndex = keep; highlight();
}
const owned = id => (GUNS[id] && S.p.guns[1]?.id === id) || (id === "armor" && S.p.armor >= 100) || (id === "med" && S.p.hp >= 100) || (id === "grenade" && S.p.nades >= 3) || (id === "kit" && S.p.kit);
function buy(item) {
  const p = S.p;
  if (S.money < item.price || owned(item.id)) return;
  S.money -= item.price; tone(880, .08);
  if (GUNS[item.id]) { p.guns[1] = gun(item.id); p.slot = 1; p.reload = 0; }
  if (item.id === "armor") p.armor = 100;
  if (item.id === "med") p.hp = 100;
  if (item.id === "grenade") p.nades++;
  if (item.id === "kit") p.kit = true;
  if (item.id === "ammo") for (const g of Object.values(p.guns)) Object.assign(g, gun(g.id));
}

/* ---------- input ---------- */
addEventListener("keydown", e => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (state === "play") {
    if (e.code === "KeyB") openShop();
    if (e.code === "KeyP" || e.code === "Escape") show("pause");
    if (e.code === "KeyR") startReload();
    if (e.code === "KeyG") throwNade();
    if (e.code === "KeyM") bigMap = !bigMap;
    if (e.code === "Digit1") swap(1);
    if (e.code === "Digit2") swap(2);
    if (e.code.startsWith("Control")) e.preventDefault();
  } else if (state === "buy" && (e.code === "KeyB" || e.code === "Escape")) show("");
  else if (state === "pause" && (e.code === "KeyP" || e.code === "Escape")) show("");
});
addEventListener("keyup", e => { keys[e.code] = false; });
addEventListener("blur", () => { for (const k in keys) keys[k] = false; mouse.fire = mouse.aim = false; if (state === "play") show("pause"); });
addEventListener("mousedown", e => { if (state === "play") { if (e.button === 0) mouse.fire = true; if (e.button === 2) mouse.aim = true; } });
addEventListener("mouseup", e => { if (e.button === 0) mouse.fire = false; if (e.button === 2) mouse.aim = false; });
addEventListener("contextmenu", e => e.preventDefault());
addEventListener("wheel", () => { if (state === "play") swap(S.p.slot === 1 ? 2 : 1); });
document.addEventListener("pointerlockchange", () => { if (!document.pointerLockElement && state === "play") show("pause"); });
addEventListener("mousemove", e => {
  if (state !== "play" || !document.pointerLockElement) return;
  const k = cfg.mouse * .00018 / (1 + S.p.aim * 1.2);
  S.p.a += e.movementX * k; S.p.pitch = clamp(S.p.pitch - e.movementY * k * (cfg.invert ? -1 : 1), -.6, .6);
});

/* controller (standard mapping used by Xbox and PlayStation pads) */
let padActive = false, prevButtons = [], padIn = { x: 0, y: 0, lx: 0, ly: 0, fire: false, aim: false, use: false, sprint: false }, crouchToggle = false, navCool = 0;
function readPad(dt) {
  const gp = [...(navigator.getGamepads?.() || [])].find(g => g && g.connected);
  $("pad").textContent = gp ? `Controller ready: ${gp.id.slice(0, 48)}` : "No controller detected. Connect one and press any button.";
  if (!gp) { padIn = { x: 0, y: 0, lx: 0, ly: 0, fire: false, aim: false, use: false, sprint: false }; prevButtons = []; return; }
  const dz = cfg.dead / 100;
  const stick = (i, j) => { const x = gp.axes[i] || 0, y = gp.axes[j] || 0, m = Math.hypot(x, y); if (m < dz) return [0, 0]; const k = Math.min(1, (m - dz) / (1 - dz)) / m; return [x * k, y * k]; };
  const [x, y] = stick(0, 1), [lx, ly] = stick(2, 3);
  const down = gp.buttons.map(b => b.pressed || b.value > .35);
  const pressed = down.map((d, i) => d && !prevButtons[i]);
  prevButtons = down;
  if (x || y || lx || ly || down.some(Boolean)) padActive = true;
  padIn = { x, y, lx, ly, fire: down[7], aim: down[6], use: down[0], sprint: down[10] };
  if (state !== "play") {
    navCool -= dt;
    pressed.forEach((p, i) => { if (p) menuPad(i); });
    if (navCool <= 0 && Math.abs(y) > .6) { menuPad(y > 0 ? 13 : 12); navCool = .2; }
    return;
  }
  if (pressed[2]) startReload();
  if (pressed[3]) openShop();
  if (pressed[1]) crouchToggle = !crouchToggle;
  if (pressed[4] || pressed[5]) swap(S.p.slot === 1 ? 2 : 1);
  if (pressed[11]) throwNade();
  if (pressed[8]) bigMap = !bigMap;
  if (pressed[9]) show("pause");
}
function rumble(strong, ms) {
  if (!cfg.rumble || !padActive) return;
  const gp = [...(navigator.getGamepads?.() || [])].find(g => g && g.connected);
  gp?.vibrationActuator?.playEffect("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: strong * .6 }).catch(() => {});
}

/* ---------- combat ---------- */
const current = () => S.p.guns[S.p.slot];
function swap(slot) { if (S.p.guns[slot] && slot !== S.p.slot) { S.p.slot = slot; S.p.reload = 0; S.p.cool = .3; tone(300, .05, .06); } }
function startReload() { const g = current(), d = GUNS[g.id]; if (!S.p.reload && g.mag < d.mag && g.reserve > 0) { S.p.reload = d.reload; tone(240, .1, .08); } }
function shoot() {
  const p = S.p, g = current(), d = GUNS[g.id];
  if (p.cool > 0 || p.reload || S.freeze > 0 || S.end) return;
  if (g.mag <= 0) { startReload(); tone(140, .05); p.cool = .2; return; }
  g.mag--; p.cool = d.rate; S.shots++; S.flash = .06;
  noise(.16, d.snd, .5); rumble(d.pellets > 1 || d.zoom ? .9 : .35, 70);
  const moving = p.speed > .3 ? 2.4 : 1, steady = (p.crouch ? .6 : 1) * (1 - p.aim * .55);
  const spread = d.zoom && p.aim < .8 ? .06 : d.spread * moving * steady + p.recoil * .35 * steady;
  let landed = false;
  for (let i = 0; i < d.pellets; i++) {
    const ang = p.a + rand(-spread, spread), tilt = p.pitch + rand(-spread, spread);
    const wall = cast(p.x, p.y, ang).d;
    let best = null, bd = wall;
    for (const e of S.enemies) {
      if (e.hp <= 0) continue;
      const dx = e.x - p.x, dy = e.y - p.y, along = dx * Math.cos(ang) + dy * Math.sin(ang), off = Math.abs(-dx * Math.sin(ang) + dy * Math.cos(ang));
      const k = KINDS[e.kind], height = .78 * k.scale;
      if (along <= 0 || along >= bd || off > .27 * k.scale) continue;
      const hitZ = eye() + tilt * along; // wall units above the floor
      if (hitZ < 0 || hitZ > height) continue;
      best = { e, head: hitZ > height * .72 }; bd = along;
    }
    if (best) {
      landed = true;
      const dmg = d.dmg * (best.head ? 2.5 : 1) * (d.pellets > 1 ? clamp(1.3 - bd / 12, .35, 1) : 1);
      hurtEnemy(best.e, dmg, best.head, d.name);
      S.fx.push({ x: p.x + Math.cos(ang) * (bd - .1), y: p.y + Math.sin(ang) * (bd - .1), z: eye() + tilt * bd, t: .18, c: "#ff4d3d" });
    } else if (Math.abs(eye() + tilt * wall - .5) < .5) S.fx.push({ x: p.x + Math.cos(ang) * (wall - .05), y: p.y + Math.sin(ang) * (wall - .05), z: eye() + tilt * wall, t: .25, c: "#ffd98a" });
  }
  if (landed) S.hits++;
  p.recoil = Math.min(.22, p.recoil + d.kick * (1 - p.aim * .35)); p.pitch = clamp(p.pitch + d.kick * .35, -.6, .6);
  for (const e of S.enemies) if (Math.hypot(e.x - p.x, e.y - p.y) < 11) e.alert = true;
}
function hurtEnemy(e, dmg, head, weapon) {
  if (e.hp <= 0) return;
  S.damage += Math.min(dmg, e.hp); e.hp -= dmg; e.alert = true; S.hitmark = head ? .22 : .12; S.headmark = head; tone(head ? 1500 : 950, .04, .08, "sine");
  if (e.hp <= 0) {
    const reward = KINDS[e.kind].reward;
    S.kills++; if (head) S.heads++; S.money = Math.min(16000, S.money + reward);
    S.streak = S.clock - S.last < 4 ? S.streak + 1 : 1; S.last = S.clock; S.best = Math.max(S.best, S.streak);
    if (S.streak > 1) { say(["DOUBLE KILL", "TRIPLE KILL", "QUAD KILL"][S.streak - 2] || `RAMPAGE × ${S.streak}`, 1.6); tone(500 + S.streak * 120, .18, .12, "triangle"); }
    if (Math.random() < .35) S.items.push({ x: e.x, y: e.y, type: Math.random() < .5 ? "hp" : "ammo" });
    feed(`${weapon}${head ? " headshot" : ""} ▸ ${e.kind}  +$${reward}`);
  }
}
function throwNade() {
  const p = S.p;
  if (!p.nades || S.freeze > 0 || S.end) return;
  p.nades--; tone(200, .12);
  S.nade.push({ x: p.x, y: p.y, vx: Math.cos(p.a) * 8, vy: Math.sin(p.a) * 8, t: 1.4 });
}
function hurtPlayer(dmg, from) {
  const p = S.p;
  if (S.end) return;
  if (p.armor > 0) { const soak = Math.min(p.armor, dmg * .5); p.armor -= soak; dmg -= soak; }
  p.hp -= dmg; rumble(.8, 140); noise(.12, 400, .4);
  const rel = Math.atan2(from.y - p.y, from.x - p.x) - p.a;
  S.hurt = { a: rel, t: .9 };
  $("hurt").style.boxShadow = "inset 0 0 140px 50px #d31414aa";
  setTimeout(() => { $("hurt").style.boxShadow = "inset 0 0 140px 50px #d3141400"; }, 90);
  if (p.hp <= 0) { p.hp = 0; finishRound(false, "You were eliminated"); }
}
const eye = () => .5 - S.p.crouch * .14;

/* ---------- rounds ---------- */
function finishRound(win, why) {
  if (S.end) return;
  S.end = S.survival && win ? 2.5 : 4;
  if (win) { S.won++; S.money = Math.min(16000, S.money + 3000); } else { S.lost++; S.money = Math.min(16000, S.money + 1900); }
  say(S.survival ? (win ? `WAVE ${S.round} CLEARED` : why) : `${win ? "ROUND WON" : "ROUND LOST"}: ${why}`, 4);
  tone(win ? 660 : 180, .5, .2, "triangle");
}
function afterRound() {
  if (S.survival ? S.p.hp <= 0 : S.won >= cfg.wins || S.lost >= cfg.wins) {
    $("overtitle").textContent = S.survival ? "OVERRUN" : S.won > S.lost ? "VICTORY" : "DEFEAT";
    $("overscore").textContent = S.survival ? `${S.map} · waves cleared: ${S.won}` : `${S.map} · rounds ${S.won} : ${S.lost}`;
    $("stats").innerHTML = table([["Eliminations", S.kills], ["Headshots", `${S.heads} (${ratio(S.heads, S.kills)})`], ["Accuracy", `${ratio(S.hits, S.shots)} (${S.hits} of ${S.shots} shots)`], ["Damage dealt", Math.round(S.damage)], ["Best kill streak", S.best]]);
    record(true);
    show("over");
    return;
  }
  if (S.p.hp <= 0) Object.assign(S.p, { guns: { 2: gun("sidearm") }, slot: 2, armor: 0, kit: false, nades: 1 });
  else if (!S.survival) for (const g of Object.values(S.p.guns)) Object.assign(g, gun(g.id));
  nextRound();
}

/* ---------- update ---------- */
let paths = null;
function update(dt) {
  const p = S.p;
  msgTimer -= dt; if (msgTimer <= 0) $("msg").textContent = "";
  S.clock += dt;
  S.items = S.items.filter(it => { // walk over a drop to collect it
    if (p.hp <= 0 || Math.hypot(it.x - p.x, it.y - p.y) > .6) return true;
    if (it.type === "hp") { if (p.hp >= 100) return true; p.hp = Math.min(100, p.hp + 25); }
    else for (const g of Object.values(p.guns)) g.reserve = Math.min(GUNS[g.id].reserve, g.reserve + GUNS[g.id].mag);
    tone(it.type === "hp" ? 760 : 560, .12, .12, "triangle"); return false;
  });
  S.flash -= dt; S.hitmark -= dt; if (S.hurt) S.hurt.t -= dt;
  if (S.end) { S.end -= dt; if (S.end <= 0) return afterRound(); }
  if (S.freeze > 0) S.freeze -= dt; else if (!S.end && !S.survival) S.time -= dt;

  // look
  let slow = 1;
  if (cfg.assist && (padIn.lx || padIn.ly)) for (const e of S.enemies) { // friction only: never turns the view
    if (e.hp <= 0) continue;
    let rel = Math.atan2(e.y - p.y, e.x - p.x) - p.a; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    if (Math.abs(rel) < .07 && visible(p, e)) { slow = .55; break; }
  }
  const look = cfg.stick * .12 * dt * slow / (1 + p.aim * 1.1);
  p.a += padIn.lx * Math.abs(padIn.lx) * look;
  p.pitch = clamp(p.pitch - padIn.ly * Math.abs(padIn.ly) * look * .55 * (cfg.invert ? -1 : 1), -.6, .6);

  // move
  p.crouch = (keys.KeyC || keys.ControlLeft || crouchToggle) ? 1 : 0;
  const aiming = mouse.aim || padIn.aim;
  p.aim += ((aiming && !p.reload ? 1 : 0) - p.aim) * Math.min(1, dt * 12);
  let fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - padIn.y, side = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + padIn.x;
  const mag = Math.hypot(fwd, side); if (mag > 1) { fwd /= mag; side /= mag; }
  const sprint = (keys.ShiftLeft || padIn.sprint) && !p.crouch && !aiming;
  const sp = (sprint ? 4.6 : 3.1) * (p.crouch ? .5 : 1) * (1 - p.aim * .4);
  const ox = p.x, oy = p.y;
  if (S.freeze <= 0 && p.hp > 0) move(p, (Math.cos(p.a) * fwd - Math.sin(p.a) * side) * sp * dt, (Math.sin(p.a) * fwd + Math.cos(p.a) * side) * sp * dt);
  p.speed = Math.hypot(p.x - ox, p.y - oy) / dt; p.bob += p.speed * dt * 2.6;

  // weapon
  p.cool -= dt; p.recoil = Math.max(0, p.recoil - dt * .35);
  if (p.reload) { p.reload -= dt; if (p.reload <= 0) { p.reload = 0; const g = current(), n = Math.min(GUNS[g.id].mag - g.mag, g.reserve); g.mag += n; g.reserve -= n; tone(420, .08); } }
  const firing = mouse.fire || padIn.fire;
  if (firing && (GUNS[current().id].auto || !p.held)) shoot();
  p.held = firing;

  // grenades
  for (const n of S.nade) {
    n.t -= dt;
    if (!solid(n.x + n.vx * dt, n.y)) n.x += n.vx * dt; else n.vx *= -.5;
    if (!solid(n.x, n.y + n.vy * dt)) n.y += n.vy * dt; else n.vy *= -.5;
    n.vx *= 1 - dt * 1.6; n.vy *= 1 - dt * 1.6;
    if (n.t <= 0) {
      noise(.7, 350, 1); rumble(1, 250);
      for (let i = 0; i < 26; i++) S.fx.push({ x: n.x + rand(-.8, .8), y: n.y + rand(-.8, .8), z: rand(0, .8), t: rand(.2, .6), c: i % 3 ? "#ff9a2e" : "#fff2a8", big: 5 });
      for (const e of S.enemies) { const d = Math.hypot(e.x - n.x, e.y - n.y); if (d < 3.2 && visible(n, e)) hurtEnemy(e, 170 * (1 - d / 3.5), false, "Grenade"); }
      const d = Math.hypot(p.x - n.x, p.y - n.y); if (d < 3 && visible(n, p)) hurtPlayer(70 * (1 - d / 3.2), n);
    }
  }
  S.nade = S.nade.filter(n => n.t > 0);
  S.fx.forEach(f => { f.t -= dt; }); S.fx = S.fx.filter(f => f.t > 0);

  // objective
  const near = S.bomb && Math.hypot(p.x - S.bomb.x, p.y - S.bomb.y) < 1.4;
  if (near && (keys.KeyE || padIn.use) && !S.end && S.freeze <= 0) {
    S.defuse += dt; if (S.defuse >= (p.kit ? 4 : 8)) finishRound(true, "Charge defused");
  } else S.defuse = 0;
  S.beep -= dt; if (S.bomb && S.beep <= 0 && !S.end && S.freeze <= 0) { S.beep = clamp(S.time / 50, .18, 1.6); const d = Math.hypot(p.x - S.bomb.x, p.y - S.bomb.y); tone(1100, .05, clamp(.14 - d * .006, .01, .14), "sine"); }

  // enemies
  S.pathT -= dt;
  if (S.pathT <= 0 || !paths) { S.pathT = .35; paths = { p: field(p.x, p.y), b: S.bomb && field(S.bomb.x, S.bomb.y) }; }
  const level = [.55, .8, 1, 1.25][cfg.diff];
  let alive = 0;
  for (const e of S.enemies) {
    if (e.hp <= 0) continue;
    alive++;
    if (S.freeze > 0 || S.end) continue;
    const k = KINDS[e.kind], d = Math.hypot(p.x - e.x, p.y - e.y), sees = d < k.range + 4 && visible(e, p);
    if (sees && d < k.range) e.alert = true;
    e.cool -= dt; e.shoot -= dt;
    if (sees) e.reach += dt; else e.reach = 0;
    let tx = 0, ty = 0;
    const hunting = S.survival || e.alert || (!e.guard && S.time < 120);
    if (sees && d < k.range * .75 && e.kind !== "scout") { // hold and strafe
      const a = Math.atan2(p.y - e.y, p.x - e.x) + Math.PI / 2;
      if (Math.random() < dt * .7) e.strafe = rand(-1, 1);
      tx = Math.cos(a) * e.strafe * .6; ty = Math.sin(a) * e.strafe * .6;
    } else if (hunting || (e.guard && Math.hypot(e.x - S.bomb.x, e.y - S.bomb.y) > 5)) {
      const f = hunting ? paths.p : paths.b, cx = e.x | 0, cy = e.y | 0;
      let best = f[cy][cx], bx = cx, by = cy;
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = f[cy + j]?.[cx + i]; if (v >= 0 && (best < 0 || v < best)) { best = v; bx = cx + i; by = cy + j; } }
      const vx = bx + .5 - e.x, vy = by + .5 - e.y, m = Math.hypot(vx, vy);
      if (m > .05 && d > .9) { tx = vx / m; ty = vy / m; }
    }
    if (tx || ty) { move(e, tx * k.speed * dt, ty * k.speed * dt, .2); e.anim += dt * k.speed * 2; }
    if (sees && d < k.range && e.reach > .75 - level * .35 && e.cool <= 0) {
      e.cool = k.rate * rand(.9, 1.7) / level; e.shoot = .14;
      noise(.12, 1100, clamp(.5 - d * .03, .06, .4));
      const chance = clamp((e.kind === "marksman" ? .75 : .62) - d * .03, .08, .8) * level * (p.speed > 3.5 ? .6 : 1) * (p.crouch ? .8 : 1);
      if (Math.random() < chance) hurtPlayer(k.dmg * (.6 + level * .4), e);
    }
  }
  S.alive = alive;
  if (!S.end && !alive) finishRound(true, "All hostiles eliminated");
  if (!S.end && !S.survival && S.time <= 0) { S.time = 0; noise(1.4, 250, 1); finishRound(false, "The charge exploded"); }
}

/* ---------- drawing ---------- */
let VW = 1280, VH = 720;
function resize() { VH = Math.min(Number(cfg.quality), Math.max(360, innerHeight * (devicePixelRatio || 1) | 0)); VW = Math.round(VH * innerWidth / Math.max(1, innerHeight)); view.width = VW; view.height = VH; ctx.imageSmoothingEnabled = true; }
addEventListener("resize", resize);
let zbuf = [];
function render() {
  const p = S.p, d = GUNS[current().id];
  const zoom = 1 + p.aim * ((d.zoom || 1.35) - 1);
  const tan = Math.tan(cfg.fov * Math.PI / 360) / zoom, focal = VW / 2 / tan;
  const bob = Math.sin(p.bob) * Math.min(1, p.speed / 3) * .012;
  const camZ = eye() + bob, horizon = VH / 2 + p.pitch * focal;
  let g = ctx.createLinearGradient(0, horizon - VH, 0, horizon);
  g.addColorStop(0, "#0a1220"); g.addColorStop(1, "#46607a"); ctx.fillStyle = g; ctx.fillRect(0, 0, VW, Math.max(0, horizon));
  g = ctx.createLinearGradient(0, horizon, 0, horizon + VH * .8);
  g.addColorStop(0, "#191b1e"); g.addColorStop(1, "#5b5348"); ctx.fillStyle = g; ctx.fillRect(0, horizon, VW, VH - horizon);

  const step = 2; zbuf = new Float32Array(VW);
  for (let x = 0; x < VW; x += step) {
    const off = Math.atan((x + step / 2 - VW / 2) / focal), hit = cast(p.x, p.y, p.a + off), dist = Math.max(.05, hit.d * Math.cos(off));
    const top = horizon - (1.15 - camZ) * focal / dist, height = 1.15 * focal / dist;
    ctx.drawImage(TEX[hit.type], hit.u * 127 | 0, 0, 1, 128, x, top, step, height);
    const shade = clamp(dist / 24 + (hit.side ? .18 : 0), 0, .82);
    ctx.fillStyle = `rgba(6,10,18,${shade})`; ctx.fillRect(x, top, step, height + 1);
    for (let i = 0; i < step; i++) zbuf[x + i] = dist;
  }

  const project = (x, y) => {
    const dx = x - p.x, dy = y - p.y, depth = dx * Math.cos(p.a) + dy * Math.sin(p.a), lat = -dx * Math.sin(p.a) + dy * Math.cos(p.a);
    return depth > .15 ? { depth, sx: VW / 2 + lat * focal / depth } : null;
  };
  const things = [];
  for (const e of S.enemies) { const s = project(e.x, e.y); if (s) things.push({ ...s, e }); }
  for (const f of S.fx) { const s = project(f.x, f.y); if (s) things.push({ ...s, f }); }
  for (const n of S.nade) { const s = project(n.x, n.y); if (s) things.push({ ...s, f: { z: .12, c: "#8cff5a", t: 1, big: 4 } }); }
  const bomb = S.bomb && project(S.bomb.x, S.bomb.y); if (bomb) things.push({ ...bomb, bomb: true });
  for (const it of S.items) { const s = project(it.x, it.y); if (s) things.push({ ...s, it }); }
  things.sort((a, b) => b.depth - a.depth);
  for (const t of things) {
    const scale = focal / t.depth, yAt = z => horizon - (z - camZ) * scale;
    if (t.f) { if (zbuf[clamp(t.sx | 0, 0, VW - 1)] > t.depth - .15) { const r = Math.max(2, scale * .012 * (t.f.big || 1)); ctx.fillStyle = t.f.c; ctx.beginPath(); ctx.arc(t.sx, yAt(t.f.z), r, 0, TAU); ctx.fill(); } continue; }
    if (t.it) {
      if (zbuf[clamp(t.sx | 0, 0, VW - 1)] > t.depth) {
        const s = scale * .2, y = yAt(.22 + Math.sin(S.clock * 4) * .02), hp = t.it.type === "hp";
        ctx.fillStyle = hp ? "#eef2f5" : "#3f5a34"; ctx.fillRect(t.sx - s / 2, y, s, s * .8);
        ctx.fillStyle = hp ? "#e03a30" : "#ffd24a";
        if (hp) { ctx.fillRect(t.sx - s * .09, y + s * .12, s * .18, s * .56); ctx.fillRect(t.sx - s * .28, y + s * .31, s * .56, s * .18); }
        else for (let i = -1; i < 2; i++) ctx.fillRect(t.sx + i * s * .24 - s * .06, y + s * .18, s * .12, s * .44);
      }
      continue;
    }
    if (t.bomb) {
      if (zbuf[clamp(t.sx | 0, 0, VW - 1)] > t.depth) { ctx.fillStyle = "#222"; ctx.fillRect(t.sx - scale * .18, yAt(.2), scale * .36, scale * .2); ctx.fillStyle = Date.now() % 600 < 300 ? "#ff3b30" : "#611"; ctx.fillRect(t.sx - scale * .04, yAt(.26), scale * .08, scale * .06); }
      continue;
    }
    const e = t.e, k = KINDS[e.kind], h = .78 * k.scale * scale, w = h * 128 / 192, left = t.sx - w / 2;
    const img = ART[e.kind][e.hp <= 0 ? 3 : e.shoot > 0 ? 2 : (e.anim % 2 | 0)];
    const cols = 4;
    for (let x = Math.max(0, left | 0); x < Math.min(VW, left + w); x += cols) {
      if (zbuf[x] < t.depth) continue;
      const u = clamp((x - left) / w * 128, 0, 127), uw = Math.min(128 - u, cols / w * 128);
      ctx.drawImage(img, u, 0, Math.max(.5, uw), 192, x, yAt(0) - h, cols + .6, h);
    }
    if (e.hp > 0 && e.hp < k.hp && zbuf[clamp(t.sx | 0, 0, VW - 1)] > t.depth) { ctx.fillStyle = "#000a"; ctx.fillRect(t.sx - w * .3, yAt(0) - h - 9, w * .6, 5); ctx.fillStyle = "#ff5244"; ctx.fillRect(t.sx - w * .3, yAt(0) - h - 9, w * .6 * e.hp / k.hp, 5); }
  }

  drawWeapon(p, d);
  drawReticle(p, d, focal);
}
function drawWeapon(p, d) {
  if (d.zoom && p.aim > .85) {
    ctx.fillStyle = "#000"; ctx.beginPath(); ctx.rect(0, 0, VW, VH); ctx.arc(VW / 2, VH / 2, VH * .44, 0, TAU, true); ctx.fill();
    ctx.strokeStyle = "#000"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(VW / 2 - VH * .44, VH / 2); ctx.lineTo(VW / 2 + VH * .44, VH / 2); ctx.moveTo(VW / 2, VH * .06); ctx.lineTo(VW / 2, VH * .94); ctx.stroke();
    return;
  }
  const u = VH / 720, id = current().id;
  const swayX = Math.cos(p.bob / 2) * 14 * Math.min(1, p.speed / 3), swayY = Math.abs(Math.sin(p.bob / 2)) * 12 * Math.min(1, p.speed / 3);
  ctx.save();
  ctx.translate(VW / 2 + (1 - p.aim) * 190 * u + swayX * u * (1 - p.aim), VH + (swayY + p.recoil * 260 + (p.reload ? 130 : 0) + p.aim * 24) * u);
  ctx.scale(u, u);
  const box = (x, y, w, h, c, r = 7) => { ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); };
  const len = { sidearm: 150, hornet: 200, breaker: 270, ranger: 290, longbow: 340 }[id];
  const tint = { sidearm: "#4a525c", hornet: "#3d4b44", breaker: "#5a4331", ranger: "#33404f", longbow: "#41503a" }[id];
  if (S.flash > 0) { const fy = -len - 55; ctx.fillStyle = "#ffcf45"; ctx.beginPath(); for (let i = 0; i < 14; i++) { const r = i % 2 ? 20 : rand(45, 85), a = i / 14 * TAU; ctx.lineTo(Math.cos(a) * r, fy + Math.sin(a) * r); } ctx.fill(); }
  box(-14, -len - 55, 28, 90, "#14181d");            // barrel
  box(-34, -len, 68, len - 30, tint, 12);            // body
  box(-22, -len + 14, 44, len - 90, "#1b2027");      // top rail
  box(-6, -len - 8, 12, 24, "#0b0e12", 3);           // front sight
  if (id === "longbow") box(-26, -len + 60, 52, 90, "#0d1115", 24);
  if (id === "breaker") box(-30, -len + 30, 60, 70, "#7a5a3c", 14);
  box(-58, -120, 60, 130, "#c79a76", 24); box(14, -70, 70, 90, "#c79a76", 26); // hands
  box(-90, -30, 80, 90, "#25303b", 22); box(40, -10, 100, 90, "#25303b", 22);  // sleeves
  ctx.restore();
}
function drawReticle(p, d, focal) {
  const cx = VW / 2, cy = VH / 2, u = VH / 720;
  if (!(d.zoom && p.aim > .85)) {
    const gap = (4 + (d.spread * (p.speed > .3 ? 2.4 : 1) + p.recoil * .35) * focal / u * (1 - p.aim * .5) * .6) * u, s = cfg.csize * u;
    ctx.strokeStyle = cfg.cross; ctx.lineWidth = Math.max(1.5, 2 * u); ctx.beginPath();
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(cx + x * gap, cy + y * gap); ctx.lineTo(cx + x * (gap + s), cy + y * (gap + s)); }
    ctx.stroke();
  }
  if (S.hitmark > 0) { ctx.strokeStyle = S.headmark ? "#ff4136" : "#fff"; ctx.lineWidth = 3 * u; ctx.beginPath(); for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { ctx.moveTo(cx + x * 8 * u, cy + y * 8 * u); ctx.lineTo(cx + x * 18 * u, cy + y * 18 * u); } ctx.stroke(); }
  if (S.hurt && S.hurt.t > 0) { ctx.strokeStyle = `rgba(255,60,50,${S.hurt.t})`; ctx.lineWidth = 9 * u; ctx.beginPath(); const a = S.hurt.a - Math.PI / 2; ctx.arc(cx, cy, 90 * u, a - .4, a + .4); ctx.stroke(); }
}
function hud() {
  const p = S.p, g = current(), d = GUNS[g.id], t = Math.ceil(S.time);
  const alive = S.enemies.filter(e => e.hp > 0).length;
  $("top").innerHTML = S.survival ? `<div class="big">WAVE ${S.round}</div><div class="lab">${alive} HOSTILES · ${S.kills} ELIMINATIONS · ACCURACY ${ratio(S.hits, S.shots)}</div>`
    : `<div class="big" style="color:${t <= 30 ? "#ff6a5c" : "#fff"}">${t / 60 | 0}:${String(t % 60).padStart(2, "0")}</div><div class="lab">ROUND ${S.round} · WON ${S.won} : ${S.lost} LOST · ${alive} HOSTILES · ACCURACY ${ratio(S.hits, S.shots)}</div>`;
  $("vitals").innerHTML = `<div><div class="lab">HEALTH</div><div class="big" style="color:${p.hp <= 30 ? "#ff6a5c" : "#fff"}">${Math.ceil(p.hp)}</div></div><div><div class="lab">ARMOUR</div><div class="big">${Math.ceil(p.armor)}</div></div><div><div class="lab">GRENADES</div><div class="big">${p.nades}</div></div>`;
  $("ammo").innerHTML = `<div class="lab">${d.name.toUpperCase()}${p.kit ? " · DEFUSE KIT" : ""}</div><div class="big">${p.reload ? "reloading" : g.mag + ` <span style="font-size:18px;color:#8fa1b3">/ ${g.reserve}</span>`}</div>`;
  $("money").textContent = `$${S.money}`;
  const near = S.bomb && Math.hypot(p.x - S.bomb.x, p.y - S.bomb.y) < 1.4, use = padActive ? "A" : "E";
  $("hint").textContent = S.freeze > 0 ? `Starting in ${Math.ceil(S.freeze)} · ${padActive ? "Y" : "B"} opens the armoury` : near && !S.end ? `Hold ${use} to defuse` : g.mag === 0 && g.reserve === 0 ? "Out of ammunition: switch weapon" : "";
  $("bar").style.display = S.defuse > 0 ? "block" : "none"; $("bar").firstElementChild.style.width = `${100 * S.defuse / (p.kit ? 4 : 8)}%`;
  const R = radar, s = 8;
  R.clearRect(0, 0, 180, 180); R.save(); R.translate(90, 90); R.rotate(-p.a - Math.PI / 2); R.translate(-p.x * s, -p.y * s);
  R.fillStyle = "#8aa0b655"; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x]) R.fillRect(x * s, y * s, s, s);
  const dot = (x, y, c, r = 3) => { R.fillStyle = c; R.beginPath(); R.arc(x * s, y * s, r, 0, TAU); R.fill(); };
  for (const e of S.enemies) if (spotted(e, alive)) dot(e.x, e.y, "#ff5244");
  for (const it of S.items) dot(it.x, it.y, it.type === "hp" ? "#fff" : "#ffd24a", 2);
  R.restore();
  if (S.bomb) {
  const bx = S.bomb.x - p.x, by = S.bomb.y - p.y, rel = Math.atan2(by, bx) - p.a - Math.PI / 2, dist = Math.min(80, Math.hypot(bx, by) * s);
  R.fillStyle = "#ffb23f"; R.font = "bold 14px Segoe UI"; R.textAlign = "center"; R.fillText(S.bomb.name, 90 + Math.cos(rel) * dist, 95 + Math.sin(rel) * dist);
  }
  R.fillStyle = "#4dff6a"; R.beginPath(); R.moveTo(90, 82); R.lineTo(96, 97); R.lineTo(84, 97); R.fill();
  drawBigMap(alive);
}
/* enemies shown on the maps: in sight, firing, or the last three */
const spotted = (e, alive) => e.hp > 0 && (alive <= 3 || e.shoot > 0 || visible(S.p, e));
function drawBigMap(alive) {
  const c = $("bigmap"); c.style.display = bigMap ? "block" : "none";
  if (!bigMap) return;
  const g = c.getContext("2d"), s = c.width / W, p = S.p;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = "#8aa0b6"; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x]) g.fillRect(x * s, y * s, s - 1, s - 1);
  const dot = (x, y, colour, r) => { g.fillStyle = colour; g.beginPath(); g.arc(x * s, y * s, r, 0, TAU); g.fill(); };
  for (const e of S.enemies) if (spotted(e, alive)) dot(e.x, e.y, "#ff5244", 6);
  for (const it of S.items) dot(it.x, it.y, it.type === "hp" ? "#fff" : "#ffd24a", 4);
  if (S.bomb) { dot(S.bomb.x, S.bomb.y, "#ffb23f", 10); g.fillStyle = "#120b00"; g.font = "bold 14px Segoe UI"; g.textAlign = "center"; g.fillText(S.bomb.name, S.bomb.x * s, S.bomb.y * s + 5); }
  g.save(); g.translate(p.x * s, p.y * s); g.rotate(p.a); g.fillStyle = "#4dff6a"; g.beginPath(); g.moveTo(12, 0); g.lineTo(-7, 8); g.lineTo(-7, -8); g.fill(); g.restore();
}

/* ---------- loop ---------- */
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, .001, .05); last = now;
  readPad(dt);
  if (S) {
    if (state === "play") update(dt);
    if (S) { render(); hud(); }
  } else { ctx.fillStyle = "#07090c"; ctx.fillRect(0, 0, VW, VH); }
  requestAnimationFrame(frame);
}
buildMap(); resize(); drawMaps(); modeInfo();
if (location.hash === "#demo") { cfg.map = 0; newMatch(); S.freeze = 0; S.p.y = 22; S.enemies.slice(0, 5).forEach((e, i) => Object.assign(e, { x: 14.5 + i * 1.8, y: 16.8 + (i % 2) })); show(""); update(.016); state = "demo"; }
requestAnimationFrame(frame);
