'use strict';
/* Vonk & Plons: De Gebroken Sterrenwacht — game-engine */

const T = 32;
const COLS = 30, ROWS = 17;
const W = COLS * T, H = ROWS * T;
const STEP = 1 / 120;
const GRAVITY = 1800;
const MAX_FALL = 720;

const GROUP_COLORS = { a: '#ff6fb5', b: '#53e0ff', c: '#9dff6b', d: '#ffb347', e: '#ffe066' };
const groupColor = (g) => GROUP_COLORS[Array.isArray(g) ? g[0] : g] || '#ffffff';

const DEFAULT_LEGEND = {
  '#': { t: 'solid' }, 'h': { t: 'half' }, 'L': { t: 'light' }, '^': { t: 'spike' },
  'D': { t: 'door' }, 'E': { t: 'exit' }, 'F': { t: 'check' }, 'i': { t: 'sign' },
  'o': { t: 'dust' }, 'K': { t: 'key' }, 'f': { t: 'fake' },
  'k': { t: 'fake', hide: 'key' }, 'q': { t: 'fake', hide: 'dust' },
  '1': { t: 'crystal', g: 'a' }, '2': { t: 'crystal', g: 'b' }, '3': { t: 'crystal', g: 'c' },
  '4': { t: 'plate', g: 'a' }, '5': { t: 'plate', g: 'b' }, '6': { t: 'plate', g: 'c' },
  'x': { t: 'gate', g: 'a' }, 'y': { t: 'gate', g: 'b' }, 'z': { t: 'gate', g: 'c' },
  'a': { t: 'lightg', g: 'a' }, 'b': { t: 'lightg', g: 'b' }, 'c': { t: 'lightg', g: 'c' },
  'A': { t: 'star', g: 'a' }, 'B': { t: 'star', g: 'b' }, 'C': { t: 'star', g: 'c' },
  '@': { t: 'crate' }, 'G': { t: 'enemy' }, 'N': { t: 'nova' }, 'P': { t: 'pip' },
};

const CHAR = {
  nova: { w: 22, h: 26, speed: 170, jumpV: Math.sqrt(2 * GRAVITY * 80), name: 'Vonk' },
  pip: { w: 18, h: 12, speed: 185, jumpV: Math.sqrt(2 * GRAVITY * 50), name: 'Plons' },
};

/* ---------------- canvas ---------------- */
const canvas = document.getElementById('game');
const mainCtx = canvas.getContext('2d');
let ctx = mainCtx;
const PF = '"Orbitron", "Exo 2", "Trebuchet MS", sans-serif';
const BF = '"Exo 2", "Trebuchet MS", sans-serif';
const RES = 2; // vooraf getekende lagen op dubbele resolutie voor scherpte
let pendingBubbles = [];
let viewScale = 1, dpr = 1;
function resize() {
  const ww = window.innerWidth, wh = window.innerHeight;
  dpr = window.devicePixelRatio || 1;
  viewScale = Math.min(ww / W, wh / H);
  canvas.width = Math.round(W * viewScale * dpr);
  canvas.height = Math.round(H * viewScale * dpr);
  canvas.style.width = Math.round(W * viewScale) + 'px';
  canvas.style.height = Math.round(H * viewScale) + 'px';
  const ui = document.getElementById('ui');
  ui.style.width = canvas.style.width;
  ui.style.height = canvas.style.height;
  ui.style.fontSize = Math.max(11, 16 * viewScale) + 'px';
}
window.addEventListener('resize', resize);

/* ---------------- opslag ---------------- */
const SAVE_KEY = 'sterrenwacht-nova-pip-v1';
let save = { unlocked: 1, done: {}, dust: {}, muted: false, music: true };
try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* leeg */ }
function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* leeg */ } }

/* ---------------- geluid ---------------- */
const Sound = (() => {
  let ac = null, master = null, musicGain = null, musicTimer = null, musicStep = 0;
  function ensure() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain(); master.gain.value = save.muted ? 0 : 0.5; master.connect(ac.destination);
      musicGain = ac.createGain(); musicGain.gain.value = 0.18; musicGain.connect(master);
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(f, dur, type = 'sine', vol = 0.3, slide = null, delay = 0, dest = null) {
    if (!ensure()) return;
    const t0 = ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest || master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function noise(dur, vol = 0.2, freq = 800, delay = 0) {
    if (!ensure()) return;
    const t0 = ac.currentTime + delay;
    const len = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = ac.createBufferSource(); s.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = ac.createGain(); g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(master); s.start(t0);
  }
  const sq = (f, d, v = 0.1, sl = null, dl = 0) => tone(f, d, 'square', v, sl, dl);
  const arp = (notes, step, d, v = 0.09, type = 'square') => notes.forEach((f, i) => tone(f, d, type, v, null, i * step));
  const fx = {
    jumpnova: () => sq(330, 0.12, 0.09, 880),
    jumppip: () => sq(660, 0.1, 0.08, 1580),
    land: () => noise(0.05, 0.12, 900),
    key: () => arp([988, 1319, 1976, 2637], 0.05, 0.09),
    dust: () => arp([1568, 2093, 3136], 0.04, 0.06),
    on: () => arp([523, 784], 0.05, 0.08),
    off: () => arp([784, 523], 0.05, 0.06),
    door: () => { arp([196, 247, 294, 392], 0.06, 0.1, 0.1); noise(0.15, 0.08, 1200); },
    die: () => { arp([880, 698, 523, 392, 262, 196], 0.045, 0.06, 0.1); noise(0.25, 0.08, 3000); },
    check: () => arp([659, 988, 1319], 0.07, 0.12, 0.08),
    win: () => { arp([523, 659, 784, 1047, 784, 1047, 1319], 0.09, 0.12, 0.09); arp([131, 196, 262], 0.21, 0.2, 0.12, 'triangle'); },
    latch: () => arp([392, 523, 659, 784, 1047], 0.06, 0.1, 0.09),
    push: () => noise(0.06, 0.06, 500),
    menu: () => sq(1047, 0.05, 0.07),
    swap: () => sq(880, 0.06, 0.08, 1320),
    respawn: () => arp([262, 392, 523, 784], 0.04, 0.08, 0.08),
    bump: () => sq(110, 0.05, 0.06),
    stomp: () => { sq(180, 0.1, 0.11, 720); noise(0.08, 0.1, 1800); },
  };
  // chiptune-loop: lead (blokgolf) en bas (driehoek)
  const N = { A2: 110, C3: 130.8, D3: 146.8, E3: 164.8, F3: 174.6, G3: 196, A3: 220, C4: 261.6, D4: 293.7, E4: 329.6, F4: 349.2, G4: 392, A4: 440, B4: 493.9, C5: 523.3, D5: 587.3, E5: 659.3 };
  const LEAD = ['A4', 0, 'A4', 'C5', 0, 'A4', 'E5', 0, 'D5', 0, 'C5', 'B4', 'A4', 0, 'E4', 0,
    'F4', 0, 'F4', 'A4', 0, 'F4', 'C5', 0, 'G4', 0, 'B4', 'D5', 'E5', 0, 'E4', 0];
  const BASS = ['A2', 'A2', 'A2', 'A2', 'F3', 'F3', 'G3', 'E3'];
  function musicTick() {
    if (!ac || save.muted || !save.music) return;
    const n = LEAD[musicStep % LEAD.length];
    if (n) tone(N[n], 0.12, 'square', 0.065, null, 0, musicGain);
    if (musicStep % 2 === 0) tone(N[BASS[(musicStep / 4) % BASS.length | 0]], 0.14, 'sawtooth', 0.11, null, 0, musicGain);
    if (musicStep % 4 === 0) tone(150, 0.12, 'sine', 0.35, 40, 0, musicGain);
    if (musicStep % 8 === 4) noise(0.08, 0.05, 2500);
    musicStep++;
  }
  return {
    play(name) { if (!save.muted && fx[name]) fx[name](); },
    unlock() { ensure(); if (!musicTimer) musicTimer = setInterval(musicTick, 135); },
    setMuted(m) { save.muted = m; writeSave(); if (master) master.gain.value = m ? 0 : 0.5; },
  };
})();

/* ---------------- invoer ---------------- */
const keys = {};
const prevKeys = {};
let padState = [{}, {}], prevPad = [{}, {}];
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  Sound.unlock();
  onKeyDown(e);
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
window.addEventListener('pointerdown', () => Sound.unlock());

function readPads() {
  prevPad = padState;
  padState = [{}, {}];
  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
  pads.slice(0, 2).forEach((p, i) => {
    const b = (n) => !!(p.buttons[n] && p.buttons[n].pressed);
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    padState[i] = {
      left: ax < -0.35 || b(14), right: ax > 0.35 || b(15), up: ay < -0.5 || b(12), down: ay > 0.5 || b(13),
      jump: b(0), back: b(1), swap: b(3) || b(4) || b(5), start: b(9), select: b(8), connected: true,
    };
  });
}
const padPressed = (i, k) => padState[i] && padState[i][k] && !(prevPad[i] && prevPad[i][k]);
const keyPressed = (c) => keys[c] && !prevKeys[c];
const anyKey = (...c) => c.some((k) => keys[k]);

let mode = 'duo'; // 'duo' of 'solo'
let active = 'nova';

function inputFor(kind) {
  const r = { left: false, right: false, jump: false };
  const wasd = { left: anyKey('KeyA'), right: anyKey('KeyD'), jump: anyKey('KeyW') };
  const arrows = { left: anyKey('ArrowLeft'), right: anyKey('ArrowRight'), jump: anyKey('ArrowUp') };
  const merge = (s) => { r.left ||= s.left; r.right ||= s.right; r.jump ||= s.jump; };
  if (mode === 'duo') {
    merge(kind === 'nova' ? wasd : arrows);
    const pi = kind === 'nova' ? 0 : 1;
    if (padState[pi].connected) merge(padState[pi]);
  } else if (kind === active) {
    merge(wasd); merge(arrows);
    if (keys.Space) r.jump = true;
    if (padState[0].connected) merge(padState[0]);
  }
  return r;
}

/* ---------------- deeltjes ---------------- */
let particles = [];
function burst(x, y, n, colors, speed = 120, life = 0.7, size = 3, grav = 200) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.3, life: life * (0.6 + Math.random() * 0.6), max: life,
      c: colors[i % colors.length], s: size * (0.6 + Math.random() * 0.8), g: grav, star: Math.random() < 0.4 });
  }
}
function updateParticles(dt) {
  for (const p of particles) { p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.98; }
  particles = particles.filter((p) => p.life > 0);
}
function drawParticles() {
  for (const p of particles) {
    const a = Math.max(0, p.life / p.max);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.c;
    if (p.star) drawStar(p.x, p.y, p.s * 1.4, p.s * 0.5, 4, p.life * 4);
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.s * a + 0.5, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

/* ---------------- tekenhulpjes ---------------- */
function drawStar(x, y, r1, r2, n = 5, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? r2 : r1, a = rot + (i * Math.PI) / n - Math.PI / 2;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill();
}
function rrect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }

/* ---------------- achtergrond ---------------- */
let bgCanvas = null;
const bgStars = [];
for (let i = 0; i < 140; i++) bgStars.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.6 + 0.3, p: Math.random() * 6, s: 0.5 + Math.random() * 2 });
let shooting = null;
function buildBackground() {
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = W * RES; bgCanvas.height = H * RES;
  const b = bgCanvas.getContext('2d');
  b.scale(RES, RES);
  const g = b.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#03030c'); g.addColorStop(0.6, '#0a0620'); g.addColorStop(1, '#1a0830');
  b.fillStyle = g; b.fillRect(0, 0, W, H);
  // nevels
  const neb = [[160, 120, 260, 'rgba(255,40,140,0.13)'], [760, 100, 300, 'rgba(0,200,255,0.10)'], [480, 470, 380, 'rgba(140,40,255,0.16)'], [900, 430, 220, 'rgba(255,120,30,0.08)']];
  for (const [x, y, r, c] of neb) {
    const rg = b.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, c); rg.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = rg; b.fillRect(0, 0, W, H);
  }
  // perspectief-raster onderin
  const hy = H * 0.62;
  b.save();
  b.beginPath(); b.rect(0, hy, W, H - hy); b.clip();
  const gg = b.createLinearGradient(0, hy, 0, H);
  gg.addColorStop(0, 'rgba(255,60,200,0)'); gg.addColorStop(1, 'rgba(255,60,200,0.28)');
  b.strokeStyle = gg; b.lineWidth = 1;
  for (let i = -20; i <= 20; i++) { b.beginPath(); b.moveTo(W / 2 + i * 14, hy); b.lineTo(W / 2 + i * 120, H); b.stroke(); }
  for (let k = 1; k < 12; k++) { const y = hy + Math.pow(k / 11, 2.2) * (H - hy); b.beginPath(); b.moveTo(0, y); b.lineTo(W, y); b.stroke(); }
  b.restore();
  // horizon-gloed
  const hg = b.createLinearGradient(0, hy - 30, 0, hy + 6);
  hg.addColorStop(0, 'rgba(255,60,200,0)'); hg.addColorStop(1, 'rgba(255,60,200,0.22)');
  b.fillStyle = hg; b.fillRect(0, hy - 30, W, 36);
  // neon-planeet met ring
  const px = 800, py = 112;
  b.save();
  b.beginPath(); b.arc(px, py, 44, 0, 7); b.clip();
  const pg = b.createLinearGradient(0, py - 44, 0, py + 44);
  pg.addColorStop(0, '#ffcf3a'); pg.addColorStop(0.5, '#ff3d8b'); pg.addColorStop(1, '#6a1bff');
  b.fillStyle = pg; b.fillRect(px - 50, py - 50, 100, 100);
  b.fillStyle = '#0a0620';
  for (let i = 0; i < 6; i++) b.fillRect(px - 50, py + 6 + i * 7, 100, 1.5 + i * 0.7);
  b.restore();
  b.shadowColor = '#ff3d8b'; b.shadowBlur = 24;
  b.strokeStyle = 'rgba(255,61,139,0.9)'; b.lineWidth = 2;
  b.beginPath(); b.arc(px, py, 44, 0, 7); b.stroke();
  b.strokeStyle = 'rgba(0,229,255,0.8)'; b.shadowColor = '#00e5ff'; b.lineWidth = 2;
  b.beginPath(); b.ellipse(px, py, 80, 15, -0.25, 0, Math.PI * 2); b.stroke();
  b.shadowBlur = 0;
  // vaste sterren
  for (let i = 0; i < bgStars.length; i++) {
    if (i % 4 === 0) continue;
    const st = bgStars[i];
    b.globalAlpha = 0.35 + hash(i, 3) * 0.5;
    b.fillStyle = st.r > 1.4 ? '#bff6ff' : '#e6dcff';
    b.beginPath(); b.arc(st.x, st.y, st.r * 0.9, 0, 7); b.fill();
  }
  b.globalAlpha = 1;
  // verre neon-torens van de sterrenwacht
  const towers = [[90, 330, 26, 120], [180, 300, 18, 90], [330, 260, 34, 140], [620, 300, 22, 100], [700, 250, 40, 160], [880, 320, 20, 110]];
  for (const [x, y, w, h] of towers) {
    b.fillStyle = 'rgba(6,4,20,0.85)'; b.fillRect(x - w / 2, y - h, w, h + 200);
    b.beginPath(); b.arc(x, y - h, w / 2, Math.PI, 0); b.fill();
    b.strokeStyle = 'rgba(120,80,255,0.45)'; b.lineWidth = 1.2;
    b.beginPath(); b.moveTo(x - w / 2, y + 200); b.lineTo(x - w / 2, y - h); b.arc(x, y - h, w / 2, Math.PI, 0); b.lineTo(x + w / 2, y + 200); b.stroke();
    for (let i = 0; i < h / 22; i++) if (hash(x, i) > 0.45) {
      b.fillStyle = hash(i, x) > 0.5 ? 'rgba(0,229,255,0.5)' : 'rgba(255,61,139,0.45)';
      b.fillRect(x - 3, y - h + 12 + i * 22, 6, 3);
    }
  }
}
function drawBackground(time) {
  if (!bgCanvas) buildBackground();
  ctx.drawImage(bgCanvas, 0, 0, W, H);
  for (let i = 0; i < bgStars.length; i += 4) {
    const s = bgStars[i];
    const tw = 0.5 + 0.5 * Math.sin(time * s.s + s.p);
    ctx.globalAlpha = 0.25 + tw * 0.75;
    ctx.fillStyle = s.r > 1.4 ? '#bff6ff' : '#e6dcff';
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.9, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (!shooting && Math.random() < 0.004) shooting = { x: Math.random() * W, y: Math.random() * H * 0.4, life: 1 };
  if (shooting) {
    shooting.x += 9; shooting.y += 4; shooting.life -= 0.025;
    const grd = ctx.createLinearGradient(shooting.x - 70, shooting.y - 31, shooting.x, shooting.y);
    grd.addColorStop(0, 'rgba(0,229,255,0)'); grd.addColorStop(1, `rgba(200,250,255,${shooting.life})`);
    ctx.strokeStyle = grd; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(shooting.x - 70, shooting.y - 31); ctx.lineTo(shooting.x, shooting.y); ctx.stroke();
    if (shooting.life <= 0) shooting = null;
  }
}

/* ---------------- level ---------------- */
let L = null;
let levelIndex = 0;

function loadLevel(idx) {
  levelIndex = idx;
  const def = LEVELS[idx];
  const legend = Object.assign({}, DEFAULT_LEGEND, def.legend || {});
  const lv = {
    def, w: COLS, h: ROWS, cells: [], items: [], signs: [], exits: [], checks: [], sources: [], crates: [], enemies: [], deaths: 0, movers: [],
    groups: {}, doors: [], fakes: [], keys: 0, dustTotal: 0, dustGot: 0, time: 0, winT: -1, players: {},
  };
  let signIdx = 0;
  const groupNames = new Set();
  for (let y = 0; y < ROWS; y++) {
    lv.cells.push([]);
    for (let x = 0; x < COLS; x++) {
      const ch = (def.map[y] || '')[x] || ' ';
      const d = legend[ch] || { t: 'empty' };
      let cell = { t: 'empty' };
      switch (d.t) {
        case 'solid': case 'half': case 'spike': case 'light':
          cell = { t: d.t }; break;
        case 'door': cell = { t: 'door', open: false, anim: 0 }; break;
        case 'gate': cell = { t: 'gate', g: d.g, open: false, anim: 0 }; groupNames.add(d.g); break;
        case 'lightg': case 'star': cell = { t: d.t, g: d.g, anim: 0 }; groupNames.add(d.g); break;
        case 'fake':
          cell = { t: 'fake' };
          if (d.hide) { lv.items.push({ type: d.hide, x, y, hidden: true, taken: false }); if (d.hide === 'dust') lv.dustTotal++; }
          break;
        case 'exit': lv.exits.push({ x, y }); break;
        case 'check': break; // geen checkpoints: dood = level opnieuw
        case 'sign': lv.signs.push({ x, y, text: (def.hints || [])[signIdx++] || '', show: 0 }); break;
        case 'dust': lv.items.push({ type: 'dust', x, y, taken: false }); lv.dustTotal++; break;
        case 'key': lv.items.push({ type: 'key', x, y, taken: false }); break;
        case 'crystal': case 'plate':
          lv.sources.push({ t: d.t, g: d.g, x, y, pressed: false, was: false, anim: 0 }); groupNames.add(d.g); break;
        case 'crate': lv.crates.push(makeCrate(x, y)); break;
        case 'enemy': lv.enemies.push(makeEnemy(x, y)); break;
        case 'nova': lv.players.nova = makePlayer('nova', x, y); break;
        case 'pip': lv.players.pip = makePlayer('pip', x, y); break;
        default: break;
      }
      lv.cells[y].push(cell);
    }
  }
  // deuren & geheime muren groeperen
  const flood = (type, list) => {
    const seen = new Set();
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (lv.cells[y][x].t !== type || seen.has(x + ',' + y)) continue;
      const id = list.length, group = { id, tiles: [], reveal: 0, open: false };
      const stack = [[x, y]];
      while (stack.length) {
        const [cx, cy] = stack.pop(); const k = cx + ',' + cy;
        if (seen.has(k) || cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS || lv.cells[cy][cx].t !== type) continue;
        seen.add(k); lv.cells[cy][cx].gid = id; group.tiles.push([cx, cy]);
        stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
      }
      list.push(group);
    }
  };
  flood('door', lv.doors);
  flood('fake', lv.fakes);
  for (const it of lv.items) if (it.hidden) it.fake = lv.cells[it.y][it.x].gid;

  for (const m of def.movers || []) {
    const mv = { x0: m.x * T, y0: m.y * T, x: m.x * T, y: m.y * T, w: m.w * T, h: 12, ex: (m.x + (m.dx || 0)) * T, ey: (m.y + (m.dy || 0)) * T,
      speed: (m.speed || 60) * 1.35, g: m.g || null, loop: !!m.loop, s: 0, dir: 1, dx: 0, dy: 0, pause: 0.9 };
    mv.len = Math.hypot(mv.ex - mv.x0, mv.ey - mv.y0) || 1;
    lv.movers.push(mv);
    if (m.g) (Array.isArray(m.g) ? m.g : [m.g]).forEach((g) => groupNames.add(g));
  }
  const gcfg = def.groups || {};
  for (const g of Object.keys(gcfg)) groupNames.add(g);
  for (const g of groupNames) {
    const c = gcfg[g] || {};
    lv.groups[g] = { mode: c.mode || 'hold', time: c.time || 4, latch: c.latch || null, active: false, timer: 0, pressedAny: false, edge: false };
  }
  L = lv;
  buildStatic();
  particles = [];
  active = 'nova';
  for (const p of Object.values(L.players)) burst(p.x + p.w / 2, p.y + p.h / 2, 12, ['#fff6c0', '#bfe8ff'], 90, 0.6);
}

function makePlayer(kind, tx, ty) {
  const c = CHAR[kind];
  const x = tx * T + (T - c.w) / 2, y = (ty + 1) * T - c.h;
  return { kind, w: c.w, h: c.h, x, y, vx: 0, vy: 0, face: 1, grounded: false, groundRef: null, coyote: 0, buffer: 0,
    jumpHeld: true, anim: 0, squash: 0, pushing: 0, dead: 0, cp: { x, y }, winT: 0, trail: [], lastDx: 0, lastDy: 0, airT: 0, landed: false };
}
function makeEnemy(tx, ty) {
  const w = 22, h = 18, x = tx * T + (T - w) / 2, y = (ty + 1) * T - h;
  return { kind: 'enemy', w, h, x, y, x0: x, y0: y, vx: 0, vy: 0, dir: -1, stun: 0, anim: 0, grounded: false, groundRef: null, lastDx: 0, lastDy: 0 };
}
const ENEMY_SPEED = 62;
function updateEnemy(e, dt) {
  e.anim += dt;
  if (e.stun > 0) {
    e.stun -= dt;
    if (e.stun <= 0) { e.x = e.x0; e.y = e.y0; e.vy = 0; e.dir = -1; burst(e.x + e.w / 2, e.y + e.h / 2, 12, ['#291814', '#ff004d', '#49333b'], 90, 0.6); }
    return;
  }
  e.vy = Math.min(MAX_FALL, e.vy + GRAVITY * dt);
  const land = moveY(e, e.vy * dt);
  if (land) { e.vy = 0; e.grounded = true; e.groundRef = land.ref || 'tile'; } else { e.grounded = false; e.groundRef = null; }
  if (e.grounded) {
    const hit = moveX(e, e.dir * ENEMY_SPEED * dt);
    const fx = e.dir > 0 ? e.x + e.w + 1 : e.x - 1;
    const bottom = e.y + e.h;
    const ground = solidsAround(e).some((r) => r.kind !== 'player' && fx >= r.x && fx <= r.x + r.w && Math.abs(r.y - bottom) < 3);
    if (hit || !ground) e.dir *= -1;
  }
  if (hazardHit(e) || e.y > H + 40) e.stun = 3;
}
function makeCrate(tx, ty) {
  const x = tx * T + 1, y = (ty + 1) * T - 30;
  return { kind: 'crate', w: 30, h: 30, x, y, vx: 0, vy: 0, x0: x, y0: y, grounded: false, groundRef: null, lastDx: 0, lastDy: 0, poof: 0 };
}

const cellAt = (x, y) => (x < 0 || x >= COLS || y < 0) ? { t: 'solid' } : (y >= ROWS ? { t: 'empty' } : L.cells[y][x]);
function isActive(g) {
  if (!g) return true;
  if (Array.isArray(g)) return g.some((k) => L.groups[k] && L.groups[k].active);
  return !!(L.groups[g] && L.groups[g].active);
}
const overlap = (a, b) => a.x < b.x + b.w - 0.001 && a.x + a.w > b.x + 0.001 && a.y < b.y + b.h - 0.001 && a.y + a.h > b.y + 0.001;

function tileRect(cell, tx, ty, e) {
  const x = tx * T, y = ty * T;
  switch (cell.t) {
    case 'solid': return { x, y, w: T, h: T, kind: 'tile' };
    case 'half': return { x, y, w: T, h: T / 2, kind: 'tile' };
    case 'door': return cell.open ? null : { x, y, w: T, h: T, kind: 'door', gid: cell.gid };
    case 'gate': return cell.open ? null : { x, y, w: T, h: T, kind: 'tile' };
    case 'light': return e.kind === 'nova' ? { x, y, w: T, h: 8, kind: 'tile', oneway: true } : null;
    case 'lightg': return e.kind === 'nova' && isActive(cell.g) ? { x, y, w: T, h: 8, kind: 'tile', oneway: true } : null;
    case 'star': return isActive(cell.g) ? { x, y, w: T, h: 10, kind: 'tile', oneway: true } : null;
    default: return null;
  }
}

function solidsAround(e, exclude) {
  const out = [];
  for (const m of L.movers) out.push({ x: m.x, y: m.y, w: m.w, h: m.h, kind: 'mover', ref: m, oneway: true });
  const x0 = Math.floor((e.x - 4) / T), x1 = Math.floor((e.x + e.w + 4) / T);
  const y0 = Math.floor((e.y - 4) / T), y1 = Math.floor((e.y + e.h + 4) / T);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const r = tileRect(cellAt(tx, ty), tx, ty, e);
    if (r) out.push(r);
  }
  for (const c of L.crates) if (c !== e && c !== exclude && !c.poof) out.push({ x: c.x, y: c.y, w: c.w, h: c.h, kind: 'crate', ref: c });
  for (const p of Object.values(L.players)) {
    if (p === e || p === exclude || p.dead || e.kind === 'enemy') continue;
    if (e.kind === 'crate') out.push({ x: p.x, y: p.y, w: p.w, h: p.h, kind: 'player', ref: p });
    else out.push({ x: p.x, y: p.y, w: p.w, h: 6, kind: 'player', ref: p, oneway: true });
  }
  return out;
}

function moveX(e, dx, exclude) {
  if (!dx) return null;
  e.x += dx;
  let hit = null;
  for (const r of solidsAround(e, exclude)) {
    if (r.oneway || !overlap(e, r)) continue;
    if (r.kind === 'crate' && e.kind === 'nova' && e.grounded) {
      const c = r.ref;
      const want = dx > 0 ? (e.x + e.w) - c.x : e.x - (c.x + c.w);
      const before = c.x;
      moveX(c, want, e);
      if (Math.abs(c.x - before) > 0.01) { e.pushing = 0.15; if (Math.random() < 0.08) Sound.play('push'); if (Math.random() < 0.3) burst(c.x + (dx > 0 ? 0 : c.w), c.y + c.h, 1, ['#c9b6ff'], 30, 0.4, 2, 50); }
      if (!overlap(e, c)) continue;
    }
    if (dx > 0) e.x = r.x - e.w; else e.x = r.x + r.w;
    hit = r;
    if (r.kind === 'door') tryOpenDoor(r.gid, e);
  }
  return hit;
}
function moveY(e, dy, exclude) {
  const prevBottom = e.y + e.h;
  e.y += dy;
  let landed = null;
  for (const r of solidsAround(e, exclude)) {
    if (!overlap(e, r)) continue;
    if (r.oneway) {
      if (dy >= 0 && prevBottom <= r.y + 0.5) { e.y = r.y - e.h; landed = r; }
      continue;
    }
    if (dy > 0) { e.y = r.y - e.h; landed = r; } else if (dy < 0) { e.y = r.y + r.h; if (e.vy < 0) { e.vy = 0; } }
    if (r.kind === 'door') tryOpenDoor(r.gid, e);
  }
  return landed;
}
function overlapsSolid(e) {
  for (const r of solidsAround(e)) if (!r.oneway && r.kind !== 'player' && overlap(e, r)) return true;
  return false;
}

function tryOpenDoor(gid, e) {
  if (e.kind === 'crate' || e.kind === 'enemy' || L.keys <= 0) return;
  const d = L.doors[gid];
  if (!d || d.open) return;
  d.open = true; L.keys--;
  for (const [x, y] of d.tiles) { L.cells[y][x].open = true; burst(x * T + 16, y * T + 16, 8, ['#ffd86b', '#c49bff'], 100, 0.7); }
  Sound.play('door');
}

/* ---------------- update ---------------- */
function updateGroups(dt) {
  const P = L.players;
  for (const g of Object.values(L.groups)) { g.pressedAny = false; g.edge = false; }
  for (const s of L.sources) {
    const box = s.t === 'crystal' ? { x: s.x * T + 4, y: s.y * T + 2, w: T - 8, h: T - 2 } : { x: s.x * T + 3, y: s.y * T + 20, w: T - 6, h: 12 };
    let pressed = false;
    if (s.t === 'crystal') pressed = !P.nova.dead && overlap(P.nova, box);
    else {
      pressed = !P.pip.dead && overlap(P.pip, box);
      for (const c of L.crates) if (!c.poof && overlap(c, box)) pressed = true;
    }
    s.pressed = pressed;
    const G = L.groups[s.g];
    if (pressed) G.pressedAny = true;
    if (pressed && !s.was) { G.edge = true; burst(s.x * T + 16, s.y * T + (s.t === 'plate' ? 28 : 12), 8, [GROUP_COLORS[s.g] || '#fff', '#fff'], 80, 0.5); }
    s.was = pressed;
    s.anim += ((pressed ? 1 : 0) - s.anim) * Math.min(1, dt * 14);
  }
  for (const [name, g] of Object.entries(L.groups)) {
    const before = g.active;
    if (g.latch) {
      if (!g.active && g.latch.every((k) => L.groups[k] && L.groups[k].active)) {
        g.active = true; Sound.play('latch');
        L.flash = 1;
      }
      continue;
    }
    if (g.mode === 'hold') g.active = g.pressedAny;
    else if (g.mode === 'timer') { if (g.pressedAny) g.timer = g.time; else g.timer = Math.max(0, g.timer - dt); g.active = g.timer > 0; }
    else if (g.mode === 'toggle') { if (g.edge) g.active = !g.active; }
    if (g.active !== before) Sound.play(g.active ? 'on' : 'off');
  }
  // dynamische tegels
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const c = L.cells[y][x];
    if (c.t === 'gate') {
      const wantOpen = isActive(c.g);
      if (!wantOpen && c.open) {
        const box = { x: x * T, y: y * T, w: T, h: T };
        const occupied = Object.values(L.players).some((p) => !p.dead && overlap(p, box)) || L.crates.some((k) => overlap(k, box));
        if (!occupied) c.open = false;
      } else c.open = wantOpen;
      c.anim += ((c.open ? 1 : 0) - c.anim) * Math.min(1, dt * 10);
    } else if (c.t === 'star' || c.t === 'lightg') {
      c.anim += ((isActive(c.g) ? 1 : 0) - c.anim) * Math.min(1, dt * 10);
    } else if (c.t === 'door') {
      c.anim += ((c.open ? 1 : 0) - c.anim) * Math.min(1, dt * 5);
    }
  }
}

function updateMovers(dt) {
  for (const m of L.movers) {
    const ox = m.x, oy = m.y;
    if (!m.g || m.loop) {
      if (m.pause > 0) m.pause -= dt;
      else if (!m.g || isActive(m.g)) {
        m.s += m.dir * (m.speed * dt) / m.len;
        if (m.s >= 1) { m.s = 1; m.dir = -1; m.pause = 1.0; } else if (m.s <= 0) { m.s = 0; m.dir = 1; m.pause = 1.0; }
      }
    } else {
      const target = isActive(m.g) ? 1 : 0;
      const st = (m.speed * dt) / m.len;
      if (m.s < target) m.s = Math.min(target, m.s + st); else if (m.s > target) m.s = Math.max(target, m.s - st);
    }
    m.x = m.x0 + (m.ex - m.x0) * m.s;
    m.y = m.y0 + (m.ey - m.y0) * m.s;
    m.dx = m.x - ox; m.dy = m.y - oy;
    if (m.dx || m.dy) {
      const riders = [...Object.values(L.players), ...L.crates].filter((e) => e.groundRef === m && !e.dead);
      for (const e of riders) {
        moveX(e, m.dx);
        if (m.dy < 0) { e.y += m.dy; if (overlapsSolid(e)) e.y -= m.dy; } else moveY(e, m.dy);
      }
    }
  }
}

function updateCrate(c, dt) {
  if (c.poof > 0) { c.poof -= dt; if (c.poof <= 0) { c.x = c.x0; c.y = c.y0; c.vx = 0; c.vy = 0; burst(c.x + 15, c.y + 15, 12, ['#ffd86b', '#fff'], 90, 0.6); } return; }
  const sx = c.x, sy = c.y;
  c.vy = Math.min(MAX_FALL, c.vy + GRAVITY * dt);
  const land = moveY(c, c.vy * dt);
  c.grounded = !!land;
  if (land) { if (c.vy > 300) Sound.play('land'); c.vy = 0; c.groundRef = land.ref || 'tile'; } else c.groundRef = null;
  if (hazardHit(c) || c.y > H + 40) { c.poof = 0.8; burst(c.x + 15, c.y + 15, 14, ['#c9b6ff', '#fff'], 120, 0.7); Sound.play('off'); }
  c.lastDx = c.x - sx; c.lastDy = c.y - sy;
}

function hazardHit(e) {
  const x0 = Math.floor(e.x / T), x1 = Math.floor((e.x + e.w) / T), y0 = Math.floor(e.y / T), y1 = Math.floor((e.y + e.h) / T);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (cellAt(tx, ty).t === 'spike' && overlap(e, { x: tx * T + 4, y: ty * T + 18, w: T - 8, h: T - 18 })) return true;
  }
  return false;
}

function killPlayer(p) {
  if (p.dead || L.winT >= 0) return;
  p.dead = 0.75;
  L.deaths++;
  Sound.play('die');
  const cols = p.kind === 'nova' ? ['#ff6c24', '#ffec27', '#ff004d'] : ['#29adff', '#c9f0ff', '#ffffff'];
  burst(p.x + p.w / 2, p.y + p.h / 2, 22, cols, 160, 0.8);
}

function updatePlayer(p, dt) {
  const c = CHAR[p.kind];
  if (p.dead) {
    p.dead -= dt;
    if (p.dead <= 0) {
      L.restart = true; // dood = hele level opnieuw (afgehandeld aan het begin van step)
    }
    return;
  }
  const sx = p.x, sy = p.y;
  const inp = L.winT >= 0 ? { left: false, right: false, jump: false } : inputFor(p.kind);
  const jumpPressed = inp.jump && !p.jumpHeld;
  p.jumpHeld = inp.jump;
  let target = 0;
  if (inp.left) target -= c.speed;
  if (inp.right) target += c.speed;
  if (p.pushing > 0 && p.grounded) target *= 0.55;
  if (target) p.face = Math.sign(target);
  const accel = p.grounded ? 2400 : 1500;
  if (p.vx < target) p.vx = Math.min(target, p.vx + accel * dt);
  else if (p.vx > target) p.vx = Math.max(target, p.vx - accel * dt);

  p.coyote = p.grounded ? 0.1 : Math.max(0, p.coyote - dt);
  p.buffer = jumpPressed ? 0.13 : Math.max(0, p.buffer - dt);
  if (p.buffer > 0 && p.coyote > 0) {
    p.vy = -c.jumpV; p.buffer = 0; p.coyote = 0; p.grounded = false; p.groundRef = null;
    Sound.play(p.kind === 'nova' ? 'jumpnova' : 'jumppip');
    p.squash = -0.6;
    burst(p.x + p.w / 2, p.y + p.h, 5, ['#e6dcff'], 50, 0.35, 2, 0);
  }
  let g = GRAVITY;
  if (p.vy < 0 && !inp.jump) g *= 2.4;
  p.vy = Math.min(MAX_FALL, p.vy + g * dt);
  p.pushing = Math.max(0, p.pushing - dt);

  moveX(p, p.vx * dt);
  const wasGrounded = p.grounded;
  const fallSpeed = p.vy;
  const land = moveY(p, p.vy * dt);
  if (land) {
    p.grounded = true; p.groundRef = land.ref || 'tile';
    if (!wasGrounded && fallSpeed > 200) { p.squash = Math.min(1, fallSpeed / 600); Sound.play('land'); burst(p.x + p.w / 2, p.y + p.h, 4, ['#e6dcff'], 40, 0.3, 2, 0); }
    p.vy = 0;
  } else {
    p.grounded = false; p.groundRef = null;
  }
  p.squash *= Math.pow(0.0005, dt);
  if (Math.abs(p.vx) > 10 && p.grounded) p.anim += dt * Math.abs(p.vx) / c.speed; else p.anim = 0;
  p.airT = p.grounded ? 0 : p.airT + dt;

  // vastgeklemd?
  if (overlapsSolid(p)) {
    let fixed = false;
    for (let k = 1; k <= 18; k++) { p.y -= 1; if (!overlapsSolid(p)) { fixed = true; break; } }
    if (!fixed) { p.y += 18; killPlayer(p); }
  }
  if (hazardHit(p) || p.y > H + 40) killPlayer(p);

  p.lastDx = p.x - sx; p.lastDy = p.y - sy;
  if (p.kind === 'nova' && Math.random() < 0.035) burst(p.x + p.w / 2 + (Math.random() - 0.5) * 10, p.y - 6, 1, ['#ffa300', '#ffec27', '#ff6c24'], 18, 0.7, 2, -70);
  if (p.kind === 'pip') {
    p.trail.unshift({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
    if (p.trail.length > 14) p.trail.pop();
  }
}

function interactions() {
  const P = L.players;
  // schaduwkrabbers: erop springen = uitschakelen, aanraken = dood
  for (const en of L.enemies) {
    if (en.stun > 0) continue;
    const box = { x: en.x + 2, y: en.y + 2, w: en.w - 4, h: en.h - 2 };
    for (const p of Object.values(P)) {
      if (p.dead || L.winT >= 0 || !overlap(p, box)) continue;
      if (p.vy > 30 && p.y + p.h - en.y < 12) {
        en.stun = 6;
        p.vy = -CHAR[p.kind].jumpV * 0.75; p.grounded = false;
        Sound.play('stomp');
        burst(en.x + en.w / 2, en.y + 4, 16, ['#ff004d', '#ffa300', '#49333b'], 130, 0.6);
        break;
      }
      if (!window.__noEnemies) killPlayer(p);
    }
  }
  for (const p of Object.values(P)) {
    if (p.dead) continue;
    // items
    for (const it of L.items) {
      if (it.taken) continue;
      const box = { x: it.x * T + 6, y: it.y * T + 6, w: T - 12, h: T - 12 };
      if (!overlap(p, box)) continue;
      it.taken = true;
      if (it.type === 'key') { L.keys++; Sound.play('key'); burst(box.x + 10, box.y + 10, 18, ['#ffe066', '#fff6c0', '#ffb347'], 140, 0.8); }
      else { L.dustGot++; Sound.play('dust'); burst(box.x + 10, box.y + 10, 14, ['#bfe8ff', '#ffffff', '#ff9ff3'], 120, 0.7); }
    }
    // geheime muren
    const x0 = Math.floor(p.x / T), x1 = Math.floor((p.x + p.w) / T), y0 = Math.floor(p.y / T), y1 = Math.floor((p.y + p.h) / T);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const c = cellAt(tx, ty);
      if (c.t === 'fake' && overlap(p, { x: tx * T, y: ty * T, w: T, h: T })) {
        const f = L.fakes[c.gid];
        if (f && !f.open) { f.open = true; Sound.play('dust'); for (const [fx, fy] of f.tiles) burst(fx * T + 16, fy * T + 16, 4, ['#a99bff', '#fff'], 60, 0.5); }
      }
    }
    // checkpoints
    for (const ck of L.checks) {
      if (overlap(p, { x: ck.x * T + 4, y: ck.y * T, w: T - 8, h: T })) {
        const nx = ck.x * T + (T - p.w) / 2, ny = (ck.y + 1) * T - p.h;
        if (p.cp.x !== nx || p.cp.y !== ny) {
          p.cp = { x: nx, y: ny };
          if (!ck.lit) { ck.lit = true; burst(ck.x * T + 16, ck.y * T + 6, 16, ['#ffe066', '#ffb347', '#fff'], 110, 0.8); }
          Sound.play('check');
        }
      }
    }
  }
  for (const f of L.fakes) f.reveal += ((f.open ? 1 : 0) - f.reveal) * 0.08;
  for (const it of L.items) if (it.hidden && L.fakes[it.fake] && L.fakes[it.fake].open) it.hidden = false;
  // bordjes
  for (const s of L.signs) {
    const cx = s.x * T + 16, cy = s.y * T + 16;
    const near = Object.values(P).some((p) => !p.dead && Math.hypot(p.x + p.w / 2 - cx, p.y + p.h / 2 - cy) < 52);
    s.show += ((near ? 1 : 0) - s.show) * 0.15;
  }
  // portaal
  const inExit = (p) => !p.dead && L.exits.some((e) => overlap(p, { x: e.x * T + 2, y: e.y * T, w: T - 4, h: T }));
  L.inExit = { nova: inExit(P.nova), pip: inExit(P.pip) };
  if (L.winT < 0 && L.inExit.nova && L.inExit.pip) {
    L.winT = 0;
    Sound.play('win');
    const ex = exitCenter();
    burst(ex.x, ex.y, 60, ['#ffe066', '#ff6fb5', '#53e0ff', '#9dff6b', '#fff'], 260, 1.4, 4, 120);
  }
}

function exitCenter() {
  let x = 0, y = 0;
  for (const e of L.exits) { x += e.x * T + 16; y += e.y * T + 16; }
  return { x: x / L.exits.length, y: y / L.exits.length - 8 };
}

function step(dt) {
  if (L.restart) {
    const deaths = L.deaths;
    loadLevel(levelIndex);
    L.deaths = deaths;
    Sound.play('respawn');
    for (const q of Object.values(L.players)) burst(q.x + q.w / 2, q.y + q.h / 2, 16, ['#fff6c0', '#bfe8ff'], 100, 0.6);
    return;
  }
  L.time += dt;
  if (L.flash) L.flash = Math.max(0, L.flash - dt * 1.5);
  updateGroups(dt);
  updateMovers(dt);
  for (const c of L.crates) updateCrate(c, dt);
  for (const en of L.enemies) updateEnemy(en, dt);
  const { nova, pip } = L.players;
  const order = pip.groundRef === nova ? [nova, pip] : [pip, nova];
  for (const p of order) {
    const base = p.groundRef;
    if (base && base !== 'tile' && (base.kind === 'nova' || base.kind === 'pip' || base.kind === 'crate') && !p.dead) {
      if (base.lastDx) moveX(p, base.lastDx);
      if (base.lastDy) { if (base.lastDy < 0) { p.y += base.lastDy; if (overlapsSolid(p)) p.y -= base.lastDy; } else moveY(p, base.lastDy); }
    }
    updatePlayer(p, dt);
  }
  interactions();
  updateParticles(dt);
  if (L.winT >= 0) {
    L.winT += dt;
    for (const p of Object.values(L.players)) p.winT += dt;
    if (Math.random() < 0.3) { const ex = exitCenter(); burst(ex.x + (Math.random() - 0.5) * 60, ex.y, 2, ['#ffe066', '#fff', '#ff9ff3'], 80, 1, 3, -40); }
    if (L.winT > 1.8 && state === 'play') levelComplete();
  }
}

/* ---------------- statische laag ---------------- */
let staticCanvas = null;
function solidAt(x, y) { const t = cellAt(x, y).t; return t === 'solid' || t === 'fake'; }
function buildStatic() {
  staticCanvas = document.createElement('canvas');
  staticCanvas.width = W * RES; staticCanvas.height = H * RES;
  const s = staticCanvas.getContext('2d');
  s.scale(RES, RES);
  for (const pass of ['fill', 'edge']) {
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const c = L.cells[y][x];
      if (c.t === 'solid') drawStoneTile(s, x, y, 1, pass);
      else if (c.t === 'half') drawHalfTile(s, x, y, pass);
      else if (c.t === 'spike' && pass === 'edge') drawSpikes(s, x, y);
    }
  }
  // geheime muren: elk in een eigen vooraf getekend canvasje (zelfde gloed als echte muren)
  for (const f of L.fakes) {
    const xs = f.tiles.map((t) => t[0]), ys = f.tiles.map((t) => t[1]);
    const x0 = Math.min(...xs) - 1, y0 = Math.min(...ys) - 1, x1 = Math.max(...xs) + 2, y1 = Math.max(...ys) + 2;
    const fc = document.createElement('canvas');
    fc.width = (x1 - x0) * T * RES; fc.height = (y1 - y0) * T * RES;
    const fx = fc.getContext('2d');
    fx.scale(RES, RES); fx.translate(-x0 * T, -y0 * T);
    for (const pass of ['fill', 'edge']) for (const [x, y] of f.tiles) drawStoneTile(fx, x, y, 1, pass);
    f.img = { c: fc, x: x0 * T, y: y0 * T, w: (x1 - x0) * T, h: (y1 - y0) * T };
  }
}
const NEON_TOP = '#00e5ff', NEON_SIDE = '#8a5cff';
function drawStoneTile(s, x, y, alpha, pass) {
  const px = x * T, py = y * T;
  s.globalAlpha = alpha;
  const top = !solidAt(x, y - 1), bot = !solidAt(x, y + 1), left = !solidAt(x - 1, y), right = !solidAt(x + 1, y);
  if (pass !== 'edge') {
    const g = s.createLinearGradient(0, py, 0, py + T);
    g.addColorStop(0, '#120e30'); g.addColorStop(1, '#0a0820');
    s.fillStyle = g; s.fillRect(px, py, T, T);
    // fijne paneelnaden en printplaat-lijntjes
    s.strokeStyle = 'rgba(138,92,255,0.14)'; s.lineWidth = 1;
    s.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1);
    if (hash(x, y) > 0.55) {
      s.strokeStyle = 'rgba(0,229,255,0.16)';
      s.beginPath(); s.moveTo(px + 6, py + 26); s.lineTo(px + 6, py + 16); s.lineTo(px + 16, py + 10); s.lineTo(px + 26, py + 10); s.stroke();
      s.fillStyle = 'rgba(0,229,255,0.3)'; s.fillRect(px + 25, py + 9, 2, 2);
    }
  }
  if (pass !== 'fill') {
    s.lineCap = 'round';
    if (left || right || bot) {
      s.strokeStyle = NEON_SIDE; s.shadowColor = NEON_SIDE; s.shadowBlur = 6; s.lineWidth = 1.5;
      s.beginPath();
      if (left) { s.moveTo(px + 1, py); s.lineTo(px + 1, py + T); }
      if (right) { s.moveTo(px + T - 1, py); s.lineTo(px + T - 1, py + T); }
      if (bot) { s.moveTo(px, py + T - 1); s.lineTo(px + T, py + T - 1); }
      s.stroke();
    }
    if (top) {
      s.shadowColor = NEON_TOP; s.shadowBlur = 12;
      s.strokeStyle = NEON_TOP; s.lineWidth = 2.5;
      s.beginPath(); s.moveTo(px, py + 1.5); s.lineTo(px + T, py + 1.5); s.stroke();
      s.shadowBlur = 0;
      s.strokeStyle = '#e8fdff'; s.lineWidth = 1;
      s.beginPath(); s.moveTo(px, py + 1.5); s.lineTo(px + T, py + 1.5); s.stroke();
    }
    s.shadowBlur = 0; s.lineCap = 'butt';
  }
  s.globalAlpha = 1;
}
function drawHalfTile(s, x, y, pass) {
  const px = x * T, py = y * T;
  if (pass === 'fill') {
    s.fillStyle = '#100c2a'; s.fillRect(px, py, T, 12);
    return;
  }
  s.shadowColor = '#ff3df0'; s.shadowBlur = 10;
  s.strokeStyle = '#ff3df0'; s.lineWidth = 2;
  s.beginPath(); s.moveTo(px, py + 1.5); s.lineTo(px + T, py + 1.5); s.stroke();
  s.shadowBlur = 0;
  s.strokeStyle = 'rgba(255,61,240,0.5)'; s.lineWidth = 1;
  s.beginPath(); s.moveTo(px, py + 11.5); s.lineTo(px + T, py + 11.5); s.stroke();
  s.strokeStyle = '#ffd6fb'; s.beginPath(); s.moveTo(px, py + 1.5); s.lineTo(px + T, py + 1.5); s.stroke();
}
function drawSpikes(s, x, y) {
  const px = x * T, py = y * T;
  s.fillStyle = 'rgba(255,30,80,0.12)'; s.fillRect(px, py + 14, T, T - 14);
  s.shadowColor = '#ff1e50'; s.shadowBlur = 10;
  s.strokeStyle = '#ff2d5f'; s.lineWidth = 1.8; s.lineJoin = 'round';
  s.beginPath();
  for (let i = 0; i < 4; i++) {
    const bx = px + i * 8, hgt = 12 + hash(x * 4 + i, y) * 5;
    s.moveTo(bx + 0.5, py + T); s.lineTo(bx + 4, py + T - hgt); s.lineTo(bx + 7.5, py + T);
  }
  s.stroke();
  s.shadowBlur = 0;
  s.fillStyle = '#ffd0dc';
  for (let i = 0; i < 4; i++) { const hgt = 12 + hash(x * 4 + i, y) * 5; s.beginPath(); s.arc(px + i * 8 + 4, py + T - hgt + 1, 1, 0, 7); s.fill(); }
  s.lineJoin = 'miter';
}

/* ---------------- dynamische objecten tekenen ---------------- */
function drawWorld(time) {
  ctx.drawImage(staticCanvas, 0, 0, W, H);
  // geheime muren
  for (const f of L.fakes) {
    ctx.globalAlpha = 1 - f.reveal * 0.78;
    ctx.drawImage(f.img.c, f.img.x, f.img.y, f.img.w, f.img.h);
    if (f.reveal > 0.05) {
      ctx.globalAlpha = f.reveal * 0.7; ctx.strokeStyle = '#00e5ff'; ctx.setLineDash([4, 4]);
      for (const [x, y] of f.tiles) ctx.strokeRect(x * T + 1.5, y * T + 1.5, T - 3, T - 3);
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const c = L.cells[y][x];
    const px = x * T, py = y * T;
    if (c.t === 'light') drawLightBridge(px, py, '#7fe8ff', 1, time, x);
    else if (c.t === 'lightg') drawLightBridge(px, py, groupColor(c.g), c.anim, time, x);
    else if (c.t === 'star') drawStarBridge(px, py, c, time, x);
    else if (c.t === 'gate') drawGate(px, py, c, time, y);
    else if (c.t === 'door') drawDoor(px, py, c, x, y);
  }
  drawExit(time);
  for (const ck of L.checks) drawCheckpoint(ck, time);
  for (const s of L.sources) s.t === 'crystal' ? drawCrystal(s, time) : drawPlate(s);
  for (const s of L.signs) drawSign(s, time);
  for (const it of L.items) if (!it.taken && !it.hidden) drawItem(it, time);
  for (const m of L.movers) drawMover(m, time);
  for (const c of L.crates) drawCrate(c);
  for (const en of L.enemies) drawEnemy(en, time);
}

function drawLightBridge(px, py, color, a, time, x) {
  if (a < 0.05) {
    ctx.globalAlpha = 0.35; ctx.strokeStyle = color; ctx.setLineDash([3, 5]);
    ctx.strokeRect(px + 1, py + 1, T - 2, 6); ctx.setLineDash([]); ctx.globalAlpha = 1; return;
  }
  ctx.globalAlpha = a * 0.22; ctx.fillStyle = color; ctx.fillRect(px, py - 4, T, 15);
  ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(0, py, 0, py + 8);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, color); g.addColorStop(1, 'rgba(127,232,255,0.15)');
  ctx.fillStyle = g; ctx.fillRect(px, py, T, 7);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  const sx = px + ((time * 30 + x * 13) % T);
  ctx.fillRect(sx, py + 2, 3, 2);
  ctx.globalAlpha = a * 0.25; ctx.fillStyle = color; ctx.fillRect(px, py + 7, T, 10);
  ctx.globalAlpha = 1;
}
function drawStarBridge(px, py, c, time, x) {
  const color = groupColor(c.g);
  if (c.anim < 0.05) {
    ctx.globalAlpha = 0.4; ctx.fillStyle = color;
    drawStar(px + 16, py + 5, 4, 1.6, 4, time + x);
    ctx.strokeStyle = color; ctx.setLineDash([2, 6]); ctx.beginPath(); ctx.moveTo(px, py + 5); ctx.lineTo(px + T, py + 5); ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha = 1; return;
  }
  ctx.globalAlpha = c.anim * 0.25; ctx.fillStyle = '#ffe066'; ctx.fillRect(px, py - 4, T, 17);
  ctx.globalAlpha = c.anim;
  const g = ctx.createLinearGradient(0, py, 0, py + 10);
  g.addColorStop(0, '#fff8d6'); g.addColorStop(1, '#ffc23d');
  ctx.fillStyle = g; rrect(px + 0.5, py, T - 1, 9, 3); ctx.fill();
  ctx.fillStyle = color; drawStar(px + 16, py + 4.5, 4, 1.8, 5, time * 2 + x);
  ctx.globalAlpha = 1;
  // tijdklok
  const G = L.groups[c.g];
  if (G && G.mode === 'timer' && G.timer > 0 && G.timer < 1.5 && Math.floor(time * 10) % 2 === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(px, py, T, 9);
  }
}
function drawGate(px, py, c, time, y) {
  const color = groupColor(c.g);
  const a = 1 - c.anim;
  const topCell = cellAt(Math.floor(px / T), y - 1).t !== 'gate';
  if (a < 0.03) {
    ctx.globalAlpha = 0.25; ctx.strokeStyle = color; ctx.setLineDash([3, 4]);
    ctx.strokeRect(px + 4, py + 1, T - 8, T - 2); ctx.setLineDash([]); ctx.globalAlpha = 1; return;
  }
  ctx.globalAlpha = 0.25 + a * 0.75;
  ctx.fillStyle = 'rgba(30,15,60,0.55)'; ctx.fillRect(px + 3, py, T - 6, T);
  const hgt = T * a;
  ctx.globalAlpha = (0.25 + a * 0.75) * 0.25; ctx.fillStyle = color; ctx.fillRect(px + 3, py, T - 6, hgt);
  ctx.globalAlpha = 0.25 + a * 0.75;
  for (let i = 0; i < 3; i++) {
    const bx = px + 6 + i * 8;
    const g = ctx.createLinearGradient(bx, 0, bx + 5, 0);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, color);
    ctx.fillStyle = g; ctx.fillRect(bx, py, 5, hgt);
  }
  if (topCell) { ctx.fillStyle = color; ctx.fillRect(px + 2, py, T - 4, 4); }
  ctx.globalAlpha = 1;
}
function drawDoor(px, py, c, x, y) {
  const a = 1 - c.anim;
  if (a < 0.02) return;
  ctx.globalAlpha = a;
  const isTop = cellAt(x, y - 1).t !== 'door', isBot = cellAt(x, y + 1).t !== 'door';
  ctx.fillStyle = 'rgba(40,20,0,0.75)'; ctx.fillRect(px + 3, py, T - 6, T);
  ctx.strokeStyle = 'rgba(255,200,40,0.35)'; ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(px + 4, py + 4 + i * 8); ctx.lineTo(px + T - 4, py + 8 + i * 8); ctx.stroke(); }
  ctx.shadowColor = '#ffc828'; ctx.shadowBlur = 10; ctx.strokeStyle = '#ffc828'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(px + 3, py); ctx.lineTo(px + 3, py + T); ctx.moveTo(px + T - 3, py); ctx.lineTo(px + T - 3, py + T);
  if (isTop) { ctx.moveTo(px + 3, py + 1); ctx.lineTo(px + T - 3, py + 1); }
  ctx.stroke();
  if (isBot) {
    ctx.beginPath(); ctx.arc(px + 16, py + 12, 4.5, 0, 7); ctx.moveTo(px + 16, py + 16.5); ctx.lineTo(px + 16, py + 23); ctx.stroke();
  }
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
}
function drawExit(time) {
  if (!L.exits.length) return;
  const { x, y } = exitCenter();
  const one = L.inExit && (L.inExit.nova || L.inExit.pip);
  const both = L.winT >= 0;
  const r = 30 + Math.sin(time * 3) * 1.5 + (both ? Math.min(20, L.winT * 25) : 0);
  // sokkel
  ctx.fillStyle = '#100c2a'; rrect(x - 34, y + 30, 68, 10, 3); ctx.fill();
  ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 10; ctx.fillStyle = '#00e5ff'; ctx.fillRect(x - 32, y + 30, 64, 2); ctx.shadowBlur = 0;
  const rg = ctx.createRadialGradient(x, y, 2, x, y, r * 1.6);
  rg.addColorStop(0, both ? 'rgba(255,255,255,0.95)' : 'rgba(255,240,200,0.75)');
  rg.addColorStop(0.45, one ? 'rgba(255,111,181,0.5)' : 'rgba(157,120,255,0.45)');
  rg.addColorStop(1, 'rgba(83,224,255,0)');
  ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(x, y, r * 1.3, r * 1.6, 0, 0, 7); ctx.fill();
  ctx.lineWidth = 4;
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = ['#ffe066', '#ff3df0', '#00e5ff'][i];
    ctx.globalAlpha = 0.8;
    const a0 = time * (1.5 + i * 0.6) + i * 2;
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.75 - i * 5, r - i * 6, 0, a0, a0 + Math.PI * 1.3);
    ctx.globalAlpha = 0.25; ctx.lineWidth = 9; ctx.stroke();
    ctx.globalAlpha = 0.9; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff';
  for (let i = 0; i < 6; i++) {
    const a = time * 2 + (i * Math.PI) / 3, rr = (r * 0.55) * (0.5 + 0.5 * Math.sin(time * 3 + i));
    drawStar(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 1.3, 3, 1.2, 4, a);
  }
}
function drawCheckpoint(ck, time) {
  const px = ck.x * T, py = ck.y * T;
  const col = ck.lit ? '#3dff9a' : '#5a5480';
  ctx.fillStyle = '#100c2a'; ctx.fillRect(px + 9, py + 28, 14, 4);
  ctx.shadowColor = col; ctx.shadowBlur = ck.lit ? 12 : 0;
  ctx.strokeStyle = col; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(px + 16, py + 28); ctx.lineTo(px + 16, py + 6); ctx.stroke();
  const pulse = ck.lit ? 1 + Math.sin(time * 5) * 0.15 : 1;
  ctx.beginPath(); ctx.arc(px + 16, py + 6, 4 * pulse, 0, 7); ctx.stroke();
  if (ck.lit) {
    ctx.fillStyle = '#d6ffe9'; ctx.beginPath(); ctx.arc(px + 16, py + 6, 2, 0, 7); ctx.fill();
    ctx.globalAlpha = 0.5 + Math.sin(time * 5) * 0.3;
    ctx.beginPath(); ctx.arc(px + 16, py + 6, 9 + Math.sin(time * 3) * 2, 0, 7); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.shadowBlur = 0;
}
function drawCrystal(s, time) {
  const px = s.x * T, py = s.y * T;
  const color = GROUP_COLORS[s.g] || '#fff';
  const G = L.groups[s.g];
  const on = G && G.active;
  ctx.fillStyle = '#100c2a'; rrect(px + 7, py + 24, 18, 8, 2); ctx.fill();
  ctx.fillStyle = color; ctx.globalAlpha = 0.7; ctx.fillRect(px + 8, py + 24, 16, 1.5); ctx.globalAlpha = 1;
  const fy = py + 12 + Math.sin(time * 2.5 + s.x) * 2;
  if (on) {
    const rg = ctx.createRadialGradient(px + 16, fy, 0, px + 16, fy, 26);
    rg.addColorStop(0, color + 'aa'); rg.addColorStop(1, color + '00');
    ctx.fillStyle = rg; ctx.fillRect(px - 12, fy - 26, 56, 52);
  }
  ctx.shadowColor = color; ctx.shadowBlur = on ? 18 : 4;
  const g = ctx.createLinearGradient(px + 8, fy - 10, px + 24, fy + 10);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, color); g.addColorStop(1, on ? color : '#2a2350');
  ctx.fillStyle = g;
  ctx.globalAlpha = on ? 1 : 0.75;
  ctx.beginPath(); ctx.moveTo(px + 16, fy - 11); ctx.lineTo(px + 23, fy); ctx.lineTo(px + 16, fy + 10); ctx.lineTo(px + 9, fy); ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath(); ctx.moveTo(px + 16, fy - 9); ctx.lineTo(px + 19, fy - 1); ctx.lineTo(px + 16, fy + 1); ctx.closePath(); ctx.fill();
  // modus-icoon
  if (G && G.mode === 'timer' && G.timer > 0) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(px + 16, fy, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (G.timer / G.time)); ctx.stroke();
  } else if (G && G.mode === 'toggle') {
    ctx.fillStyle = on ? '#fff' : 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.arc(px + 16, py + 28, 2, 0, 7); ctx.fill();
  }
}
function drawPlate(s) {
  const px = s.x * T, py = s.y * T;
  const color = GROUP_COLORS[s.g] || '#fff';
  const G = L.groups[s.g];
  const depth = s.anim * 3;
  ctx.fillStyle = '#100c2a'; rrect(px + 2, py + 26, T - 4, 6, 2); ctx.fill();
  ctx.shadowColor = color; ctx.shadowBlur = G && G.active ? 14 : 3;
  ctx.fillStyle = color; rrect(px + 4, py + 22 + depth, T - 8, 5, 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillRect(px + 7, py + 23 + depth, T - 14, 1.5);
  // zwaartekracht-pijltjes
  ctx.globalAlpha = 0.5 + 0.3 * Math.sin(L.time * 4);
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(px + 12, py + 12); ctx.lineTo(px + 20, py + 12); ctx.lineTo(px + 16, py + 18); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;
  if (G && G.mode === 'timer' && G.timer > 0) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px + 16, py + 12, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (G.timer / G.time)); ctx.stroke();
  }
}
function drawSign(s, time) {
  const px = s.x * T, py = s.y * T;
  ctx.fillStyle = '#1a1540'; ctx.fillRect(px + 15, py + 20, 2, 12);
  ctx.fillStyle = 'rgba(10,8,32,0.85)'; rrect(px + 5, py + 4, 22, 17, 3); ctx.fill();
  ctx.shadowColor = '#ffe066'; ctx.shadowBlur = 10;
  ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 1.5; rrect(px + 5, py + 4, 22, 17, 3); ctx.stroke();
  ctx.fillStyle = '#fff6c0'; ctx.font = `bold 12px ${PF}`; ctx.textAlign = 'center';
  ctx.fillText('?', px + 16, py + 17 + Math.sin(time * 3) * 0.8);
  ctx.shadowBlur = 0;
  if (s.show > 0.05) pendingBubbles.push([px + 16, py + 2, s.text, s.show]);
}
function wrapText(text, maxW) {
  const words = text.split(' '); const lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines;
}
function fillHint(text) {
  const nova = mode === 'duo' ? 'A/D + W' : 'pijltjes of WASD (Tab = wisselen)';
  const pip = mode === 'duo' ? '←/→ + ↑' : 'dezelfde toetsen';
  return text.replace('{NOVA}', nova).replace('{PIP}', pip);
}
function speechBubble(x, y, text, a) {
  ctx.font = `600 13px ${BF}`;
  const lines = wrapText(fillHint(text), 250);
  const w = Math.min(280, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 26), h = lines.length * 17 + 16;
  const bx = Math.round(Math.max(6, Math.min(W - w - 6, x - w / 2)));
  let by = Math.round(y - h - 14);
  if (by < 40) by = 40;
  ctx.globalAlpha = Math.min(1, a * 1.5);
  ctx.fillStyle = 'rgba(8,6,28,0.92)'; rrect(bx, by, w, h, 6); ctx.fill();
  ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 12;
  ctx.strokeStyle = '#00e5ff'; ctx.lineWidth = 1.5; rrect(bx, by, w, h, 6); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(8,6,28,0.92)';
  ctx.beginPath(); ctx.moveTo(x - 6, by + h - 0.5); ctx.lineTo(x, by + h + 8); ctx.lineTo(x + 6, by + h - 0.5); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x - 6, by + h); ctx.lineTo(x, by + h + 8); ctx.lineTo(x + 6, by + h); ctx.stroke();
  ctx.fillStyle = '#e6f9ff'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, bx + 13, by + 9 + i * 17));
  ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
}
function drawItem(it, time) {
  const cx = it.x * T + 16, cy = it.y * T + 16 + Math.sin(time * 3 + it.x) * 3;
  if (it.type === 'key') {
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, 18); rg.addColorStop(0, 'rgba(255,224,102,0.5)'); rg.addColorStop(1, 'rgba(255,224,102,0)');
    ctx.fillStyle = rg; ctx.fillRect(cx - 18, cy - 18, 36, 36);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.sin(time * 2) * 0.2);
    ctx.fillStyle = '#ffd23d'; ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1;
    drawStar(-4, -3, 7, 3.2, 5, 0); ctx.stroke();
    ctx.fillRect(1, -1.5, 11, 3); ctx.fillRect(8, 1, 2.5, 4); ctx.fillRect(4.5, 1, 2.5, 3);
    ctx.restore();
  } else {
    ctx.fillStyle = '#bfe8ff'; ctx.shadowColor = '#bfe8ff'; ctx.shadowBlur = 10;
    drawStar(cx, cy, 7, 2.6, 4, time * 1.5);
    ctx.fillStyle = '#fff'; drawStar(cx, cy, 3.5, 1.3, 4, -time);
    ctx.shadowBlur = 0;
  }
}
function drawMover(m, time) {
  const color = m.g ? groupColor(m.g) : '#00e5ff';
  const on = !m.g || isActive(m.g);
  ctx.fillStyle = '#0e0b28'; rrect(m.x, m.y, m.w, m.h, 3); ctx.fill();
  ctx.globalAlpha = on ? 1 : 0.45;
  ctx.shadowColor = color; ctx.shadowBlur = on ? 12 : 0;
  ctx.strokeStyle = color; ctx.lineWidth = 2; rrect(m.x + 1, m.y + 1, m.w - 2, m.h - 2, 3); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = color;
  const n = Math.floor(m.w / 8);
  for (let i = 0; i < n; i++) if ((i + Math.floor(time * 8)) % 4 === 0) ctx.fillRect(m.x + 4 + i * 8, m.y + m.h / 2 - 1, 4, 2);
  // stuwer-gloed
  ctx.globalAlpha = (on ? 0.45 : 0.15) + 0.15 * Math.sin(time * 9);
  const tg = ctx.createLinearGradient(0, m.y + m.h, 0, m.y + m.h + 10);
  tg.addColorStop(0, color); tg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = tg; ctx.fillRect(m.x + m.w * 0.2, m.y + m.h, m.w * 0.6, 10);
  ctx.globalAlpha = 1;
}
function drawEnemy(e, time) {
  const cx = e.x + e.w / 2, by = e.y + e.h;
  if (e.stun > 0) {
    if (e.stun < 5.2) return;
    ctx.fillStyle = '#140a1e'; ctx.fillRect(cx - 12, by - 4, 24, 4);
    ctx.fillStyle = '#ff1e50'; ctx.fillRect(cx - 6, by - 3, 3, 1.5); ctx.fillRect(cx + 3, by - 3, 3, 1.5);
    return;
  }
  const step = Math.sin(e.anim * 16);
  ctx.save(); ctx.translate(cx, by); ctx.scale(e.dir, 1);
  ctx.shadowColor = '#ff1e50'; ctx.shadowBlur = 8;
  ctx.strokeStyle = '#ff1e50'; ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) {
    const lx = -7 + i * 6, s2 = (i % 2 ? step : -step) * 2;
    ctx.beginPath(); ctx.moveTo(lx, -6); ctx.lineTo(lx - 3 + s2, 0); ctx.stroke();
  }
  ctx.fillStyle = '#12081c'; ctx.beginPath(); ctx.ellipse(0, -9, 11.5, 8, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ff1e50';
  for (let i = 0; i < 4; i++) { const sx = -8 + i * 5; ctx.beginPath(); ctx.moveTo(sx - 2, -15); ctx.lineTo(sx, -20 - (i % 2) * 2); ctx.lineTo(sx + 2, -15); ctx.closePath(); ctx.fill(); }
  ctx.beginPath(); ctx.ellipse(11, -7 + step, 3.5, 2.5, 0.4, 0, 7); ctx.stroke();
  ctx.fillStyle = '#ffe0e8'; ctx.shadowBlur = 10;
  ctx.fillRect(2, -12, 3, 2.5); ctx.fillRect(7, -12, 3, 2.5);
  ctx.restore();
}
function drawCrate(c) {
  if (c.poof > 0) return;
  const { x, y, w, h } = c;
  ctx.fillStyle = '#140e2e'; rrect(x, y, w, h, 3); ctx.fill();
  ctx.shadowColor = '#ff8a1e'; ctx.shadowBlur = 10;
  ctx.strokeStyle = '#ff8a1e'; ctx.lineWidth = 2; rrect(x + 1, y + 1, w - 2, h - 2, 3); ctx.stroke();
  ctx.lineWidth = 1.2; ctx.globalAlpha = 0.6;
  ctx.beginPath(); ctx.moveTo(x + 5, y + 5); ctx.lineTo(x + w - 5, y + h - 5); ctx.moveTo(x + w - 5, y + 5); ctx.lineTo(x + 5, y + h - 5); ctx.stroke();
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffd6a8'; drawStar(x + w / 2, y + h / 2, 5, 2.2, 4, 0);
}
/* ---------------- personages ---------------- */
// vlammetje met de basis op (x, y), drie kleurlagen die flakkeren
function drawFlame(x, y, w, h, time, seed) {
  const f = Math.sin(time * 17 + seed) * 0.16 + Math.sin(time * 11 + seed * 2.3) * 0.1;
  const sway = Math.sin(time * 9 + seed) * w * 0.25;
  for (const [c, k] of [['#ff004d', 1], ['#ffa300', 0.72], ['#ffec27', 0.42]]) {
    const ww = w * k, hh = h * (1 + f) * k;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(x - ww / 2, y);
    ctx.quadraticCurveTo(x - ww * 0.65, y - hh * 0.55, x + sway * k, y - hh);
    ctx.quadraticCurveTo(x + ww * 0.65, y - hh * 0.55, x + ww / 2, y);
    ctx.closePath(); ctx.fill();
  }
}
function drawBrow(x1, y1, x2, y2, t) {
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.moveTo(x1, y1 - t / 2); ctx.lineTo(x2, y2 - t / 2); ctx.lineTo(x2, y2 + t / 2); ctx.lineTo(x1, y1 + t / 2); ctx.closePath(); ctx.fill();
}
function drawEyes(list, happy, blink, wide, dark = '#291814') {
  for (const [ex, ey, r] of list) {
    if (happy) { ctx.strokeStyle = dark; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(ex, ey + 0.5, r * 0.8, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); continue; }
    if (blink) { ctx.fillStyle = dark; ctx.fillRect(ex - r, ey - 0.5, r * 2, 1.3); continue; }
    const rr = wide ? r * 1.2 : r;
    ctx.fillStyle = '#fff1e8'; ctx.beginPath(); ctx.ellipse(ex, ey, rr * 0.85, rr, 0, 0, 7); ctx.fill();
    ctx.fillStyle = dark; ctx.beginPath(); ctx.ellipse(ex + rr * 0.25, ey + rr * 0.1, rr * 0.55, rr * 0.7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex + rr * 0.45, ey - rr * 0.3, rr * 0.28, 0, 7); ctx.fill();
  }
}

/* Vonk (intern 'nova') — vuurwezentje */
function drawNova(p, time, opts = {}) {
  if (p.dead) return;
  const cx = p.x + p.w / 2, by = p.y + p.h;
  const walking = p.grounded && Math.abs(p.vx) > 10;
  const airborne = !p.grounded;
  const falling = airborne && p.vy > 160;
  let hop = 0, spin = 0;
  if (p.winT > 0) { hop = Math.abs(Math.sin(p.winT * 7)) * 12; spin = p.winT < 0.6 ? p.winT * Math.PI * 2 / 0.6 : 0; }
  ctx.save();
  ctx.translate(cx, by - hop);
  let sx = 1, sy = 1;
  if (p.squash > 0) { sx = 1 + p.squash * 0.3; sy = 1 - p.squash * 0.28; }
  else if (p.squash < 0) { sx = 1 + p.squash * 0.15; sy = 1 - p.squash * 0.15; }
  if (airborne && p.vy < -100) { sx *= 0.92; sy *= 1.08; }
  ctx.scale((sx * p.face * Math.cos(spin) || 0.01) * 1.2, sy * 1.2);
  ctx.rotate(p.pushing > 0 ? 0.22 : (walking ? 0.06 : 0));
  const bob = walking ? Math.abs(Math.sin(p.anim * 12)) * 1.6 : Math.sin(time * 2.2) * 0.6;
  const leg = walking ? Math.sin(p.anim * 12) * 3.2 : (airborne ? 2 : 0);
  // gloed
  const rg = ctx.createRadialGradient(0, -14, 2, 0, -14, 26);
  rg.addColorStop(0, 'rgba(255,140,40,0.35)'); rg.addColorStop(1, 'rgba(255,80,0,0)');
  ctx.fillStyle = rg; ctx.fillRect(-26, -40, 52, 52);
  // staart met vlam
  const tw = Math.sin(time * 4) * 2 + (walking ? Math.sin(p.anim * 12) * 1.5 : 0);
  ctx.strokeStyle = '#ff6c24'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-6, -9 - bob); ctx.quadraticCurveTo(-15, -8 - bob, -16, -15 - bob + tw * 0.3); ctx.stroke();
  ctx.lineCap = 'butt';
  drawFlame(-16, -15 - bob + tw * 0.3, 8, falling ? 9 : 13, time, 1);
  // pootjes
  ctx.fillStyle = '#291814';
  const legY = -5 - bob * 0.3;
  rrect(-8 - leg * 0.5, legY, 4, 6, 2); ctx.fill();
  rrect(-3 + leg * 0.5, legY, 4, 6, 2); ctx.fill();
  ctx.fillStyle = '#422136';
  rrect(3 + leg * 0.6, legY, 4, 6, 2); ctx.fill();
  if (p.pushing > 0) { rrect(9, -14 - bob, 7, 4, 2); ctx.fill(); } else { rrect(7 - leg * 0.6, legY, 4, 6, 2); ctx.fill(); }
  // lijf
  const bg = ctx.createLinearGradient(0, -18, 0, -2);
  bg.addColorStop(0, '#ff6c24'); bg.addColorStop(1, '#be1250');
  ctx.shadowColor = '#ff5a1e'; ctx.shadowBlur = 12; ctx.fillStyle = bg; ctx.beginPath(); ctx.ellipse(0, -10 - bob, 10.5, 8, 0, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffb36b'; ctx.lineWidth = 0.9; ctx.stroke();
  ctx.fillStyle = '#742f29'; ctx.beginPath(); ctx.ellipse(3.5, -8 - bob, 5.5, 4.5, 0, 0, 7); ctx.fill();
  // vlammenkuif (achter het hoofd)
  const hx = 6, hy = -19 - bob;
  const big = falling ? 1.55 : 1.3;
  drawFlame(hx - 4, hy - 4, 6, 9 * big, time, 2);
  drawFlame(hx + 1, hy - 6, 7, 12 * big, time, 3);
  drawFlame(hx + 5, hy - 4, 5, 8 * big, time, 4);
  // hoorns
  ctx.fillStyle = '#291814';
  ctx.beginPath(); ctx.moveTo(hx - 6, hy - 4); ctx.quadraticCurveTo(hx - 10, hy - 9, hx - 8, hy - 13); ctx.quadraticCurveTo(hx - 6, hy - 8, hx - 3, hy - 6); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(hx + 4, hy - 7); ctx.quadraticCurveTo(hx + 6, hy - 12, hx + 9, hy - 13); ctx.quadraticCurveTo(hx + 7, hy - 9, hx + 7, hy - 5); ctx.closePath(); ctx.fill();
  // hoofd
  const hg = ctx.createRadialGradient(hx - 2, hy - 3, 1, hx, hy, 9);
  hg.addColorStop(0, '#ffa300'); hg.addColorStop(1, '#be1250');
  ctx.shadowColor = '#ff5a1e'; ctx.shadowBlur = 12; ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hx, hy, 8.5, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffd08a'; ctx.lineWidth = 0.9; ctx.stroke();
  // snuitje
  ctx.fillStyle = '#ff6c24'; ctx.beginPath(); ctx.ellipse(hx + 6, hy + 2.5, 4.8, 3.4, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#742f29'; ctx.beginPath(); ctx.arc(hx + 10, hy + 1.5, 1.4, 0, 7); ctx.fill();
  ctx.strokeStyle = '#291814'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(hx + 4, hy + 4.2); ctx.lineTo(hx + 10, hy + 3.4); ctx.stroke();
  ctx.fillStyle = '#fff1e8'; ctx.beginPath(); ctx.moveTo(hx + 7.5, hy + 3.8); ctx.lineTo(hx + 9, hy + 3.6); ctx.lineTo(hx + 8.3, hy + 5.6); ctx.closePath(); ctx.fill();
  drawEyes([[hx + 3.5, hy - 1.5, 2.6]], p.winT > 0, Math.sin(time * 1.3 + 1) > 0.985, falling);
  if (p.winT <= 0) drawBrow(hx + 0.3, hy - 5.6, hx + 7, hy - 3, 2);
  ctx.restore();
  if (opts.indicator) drawIndicator(cx, p.y - 26 - hop, '#ff6c24', time);
}

/* Plons (intern 'pip') — waterwezentje */
function drawPip(p, time, opts = {}) {
  if (p.dead) return;
  const cx = p.x + p.w / 2, by = p.y + p.h;
  // belletjesspoor
  for (let i = 2; i < p.trail.length; i += 2) {
    const t = p.trail[i], k = 1 - i / p.trail.length;
    ctx.globalAlpha = k * 0.8;
    ctx.strokeStyle = '#c9f0ff'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(t.x + Math.sin(time * 6 + i) * 1.5, t.y - i * 0.6, 1.2 + (i % 4) * 0.6, 0, 7); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  let hop = 0;
  if (p.winT > 0) hop = Math.abs(Math.sin(p.winT * 8 + 1)) * 14;
  const walking = p.grounded && Math.abs(p.vx) > 10;
  const airborne = !p.grounded;
  const falling = airborne && p.vy > 160;
  ctx.save();
  ctx.translate(cx, by - 9 - hop);
  let sx = 1, sy = 1;
  if (p.squash > 0) { sx = 1 + p.squash * 0.35; sy = 1 - p.squash * 0.3; }
  if (airborne && p.vy < -100) { sx = 0.88; sy = 1.14; }
  if (walking) { const w = Math.sin(p.anim * 16) * 0.07; sx += w; sy -= w; }
  ctx.translate(0, 7 * (1 - sy));
  ctx.scale(sx * p.face * 1.25, sy * 1.25);
  if (p.winT > 0) ctx.rotate(Math.sin(p.winT * 8) * 0.3);
  // gloed
  const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, 16);
  rg.addColorStop(0, 'rgba(80,190,255,0.35)'); rg.addColorStop(1, 'rgba(40,120,255,0)');
  ctx.fillStyle = rg; ctx.fillRect(-16, -18, 32, 34);
  // druppelstaart
  const wag = Math.sin(time * 6 + (walking ? p.anim * 10 : 0)) * 1.5;
  ctx.fillStyle = '#29adff';
  ctx.beginPath(); ctx.moveTo(-5, -1); ctx.quadraticCurveTo(-11, -3 + wag, -13, -6 + wag); ctx.quadraticCurveTo(-10, 2, -5, 4); ctx.closePath(); ctx.fill();
  // voetjes
  ctx.fillStyle = '#111d35';
  const st = walking ? Math.sin(p.anim * 16) * 1.5 : 0;
  ctx.beginPath(); ctx.ellipse(-3 + st, 7.5, 2.6, 1.6, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(3.5 - st, 7.5, 2.6, 1.6, 0, 0, 7); ctx.fill();
  // golvinnetje op het hoofd
  const fin = Math.sin(time * 5) * 0.8;
  ctx.fillStyle = '#065ab5';
  ctx.beginPath(); ctx.moveTo(-6, -5); ctx.quadraticCurveTo(-4, -12 + fin, 2, -17 + fin); ctx.quadraticCurveTo(0, -10, 3, -5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#29adff';
  ctx.beginPath(); ctx.moveTo(-3, -7); ctx.quadraticCurveTo(-2, -11 + fin, 1, -14 + fin); ctx.quadraticCurveTo(-0.5, -10, 0, -7); ctx.closePath(); ctx.fill();
  // lijf
  const bg = ctx.createRadialGradient(-2, -3, 1, 0, 0, 9);
  bg.addColorStop(0, '#29adff'); bg.addColorStop(0.6, '#065ab5'); bg.addColorStop(1, '#1d2b53');
  ctx.shadowColor = '#00b4ff'; ctx.shadowBlur = 12; ctx.fillStyle = bg; ctx.beginPath(); ctx.ellipse(0, 0, 8.5, 8, 0, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = '#9be8ff'; ctx.lineWidth = 0.9; ctx.stroke();
  ctx.fillStyle = '#29adff'; ctx.beginPath(); ctx.ellipse(1.5, 3.5, 5, 3.4, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(-4, -4, 1.8, 1.2, -0.6, 0, 7); ctx.fill();
  // gezichtje
  drawEyes([[0.8, -1.2, 2.4], [5.6, -1.2, 2.4]], p.winT > 0, Math.sin(time * 1.1) > 0.985, falling, '#111d35');
  ctx.strokeStyle = '#000'; ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.moveTo(0.5, 3.8); ctx.lineTo(6.5, 3); ctx.stroke();
  ctx.fillStyle = '#fff1e8'; ctx.beginPath(); ctx.moveTo(4, 3.4); ctx.lineTo(5.4, 3.2); ctx.lineTo(4.8, 5); ctx.closePath(); ctx.fill();
  if (p.winT <= 0) { drawBrow(-2.2, -5.4, 2.6, -3.7, 1.6); drawBrow(8.6, -5.4, 3.8, -3.7, 1.6); }
  ctx.restore();
  if (opts.indicator) drawIndicator(cx, p.y - 22 - hop, '#29adff', time);
}
function drawIndicator(x, y, color, time) {
  const b = Math.sin(time * 6) * 2;
  ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.moveTo(x - 5, y + b - 6); ctx.lineTo(x + 5, y + b - 6); ctx.lineTo(x, y + b); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
}

/* ---------------- HUD ---------------- */
function drawHUD() {
  const g = ctx.createLinearGradient(0, 0, 0, 36);
  g.addColorStop(0, 'rgba(4,3,16,0.95)'); g.addColorStop(1, 'rgba(4,3,16,0.75)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 34);
  ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 8; ctx.fillStyle = '#00e5ff'; ctx.fillRect(0, 33, W, 1.5); ctx.shadowBlur = 0;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = `700 13px ${PF}`;
  ctx.fillStyle = '#00e5ff'; ctx.fillText(`LV ${String(levelIndex + 1).padStart(2, '0')}`, 12, 17);
  ctx.font = `600 14px ${BF}`;
  ctx.fillStyle = '#e6f9ff'; ctx.fillText(L.def.name.toUpperCase(), 76, 17);
  ctx.textAlign = 'right'; ctx.font = `700 12px ${PF}`;
  let x = W - 12;
  const dead = `DOOD ${L.deaths}`;
  ctx.fillStyle = '#ff2d5f'; ctx.fillText(dead, x, 17); x -= ctx.measureText(dead).width + 18;
  const dust = `${L.dustGot}/${L.dustTotal}`;
  ctx.fillStyle = '#9be8ff'; ctx.fillText(dust, x, 17); x -= ctx.measureText(dust).width + 16;
  drawStar(x, 16, 7, 2.6, 4, 0); x -= 22;
  const k = `x${L.keys}`;
  ctx.fillStyle = '#ffe066'; ctx.fillText(k, x, 17); x -= ctx.measureText(k).width + 14;
  ctx.fillStyle = '#ffc828'; drawStar(x, 16, 7, 3, 5, 0);
  ctx.textAlign = 'center'; ctx.font = `500 11px ${BF}`; ctx.fillStyle = '#8f88c0';
  const help = mode === 'solo'
    ? `Speler: ${active === 'nova' ? 'VONK' : 'PLONS'}  ·  Tab = wissel  ·  R = opnieuw  ·  Esc = pauze`
    : 'Vonk: WASD  ·  Plons: pijltjes  ·  R = opnieuw  ·  Esc = pauze';
  ctx.fillText(help, W / 2 - 10, 17);
  ctx.textBaseline = 'alphabetic';
  if (L.flash) { ctx.fillStyle = `rgba(230,250,255,${L.flash * 0.35})`; ctx.fillRect(0, 0, W, H); }
}

/* ---------------- render ---------------- */
let menuPlayers = null;
function render(time, dt) {
  ctx = mainCtx;
  ctx.setTransform(viewScale * dpr, 0, 0, viewScale * dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  pendingBubbles = [];
  drawBackground(time);
  const inGame = L && (state === 'play' || state === 'paused' || state === 'intro' || state === 'complete');
  if (inGame) {
    drawWorld(time);
    const { nova, pip } = L.players;
    const showInd = mode === 'solo' && state === 'play' && L.winT < 0;
    const drawOrder = active === 'nova' ? [pip, nova] : [nova, pip];
    for (const p of drawOrder) p.kind === 'nova' ? drawNova(p, time, { indicator: showInd && active === 'nova' }) : drawPip(p, time, { indicator: showInd && active === 'pip' });
    drawParticles();
    for (const b of pendingBubbles) speechBubble(...b);
    drawHUD();
  } else {
    drawMenuScene(time);
    if (state === 'ending') drawEnding(time, dt);
  }
}
function drawMenuScene(time) {
  if (!menuPlayers) {
    menuPlayers = { nova: makePlayer('nova', 0, 0), pip: makePlayer('pip', 0, 0) };
    menuPlayers.nova.grounded = menuPlayers.pip.grounded = true;
  }
  const { nova, pip } = menuPlayers;
  // zwevend eilandje
  const ix = W / 2, iy = H - 70 + Math.sin(time) * 4;
  ctx.fillStyle = '#0e0b28';
  ctx.beginPath(); ctx.moveTo(ix - 120, iy); ctx.lineTo(ix + 120, iy); ctx.lineTo(ix + 60, iy + 40); ctx.lineTo(ix, iy + 60); ctx.lineTo(ix - 70, iy + 36); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#8a5cff'; ctx.lineWidth = 1.5; ctx.shadowColor = '#8a5cff'; ctx.shadowBlur = 8; ctx.stroke();
  ctx.strokeStyle = '#00e5ff'; ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 14; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(ix - 120, iy); ctx.lineTo(ix + 120, iy); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.strokeStyle = '#e8fdff'; ctx.lineWidth = 1; ctx.stroke();
  if (state === 'ending') return;
  nova.x = ix - 50; nova.y = iy - nova.h - 4; nova.face = 1;
  pip.x = ix + 30 + Math.sin(time * 1.5) * 6; pip.y = iy - pip.h - 4 - Math.abs(Math.sin(time * 3)) * 10; pip.face = -1;
  pip.grounded = pip.y > iy - pip.h - 6;
  pip.trail.unshift({ x: pip.x + pip.w / 2, y: pip.y + pip.h / 2 }); if (pip.trail.length > 10) pip.trail.pop();
  drawNova(nova, time); drawPip(pip, time);
  updateParticles(1 / 60); drawParticles();
}

/* ---------------- spelstatus & UI ---------------- */
let state = 'menu';
const $ = (id) => document.getElementById(id);
const screens = ['menu', 'levels', 'help', 'pause', 'intro', 'complete', 'ending'];
function show(id) {
  for (const s of screens) $('scr-' + s).classList.toggle('hidden', s !== id);
  const scr = id && $('scr-' + id);
  if (scr) { const f = scr.querySelector('button:not([disabled])'); if (f) setTimeout(() => f.focus(), 30); }
}

function startLevel(idx) {
  loadLevel(idx);
  state = 'intro';
  const def = LEVELS[idx];
  $('intro-num').textContent = `Level ${idx + 1} van ${LEVELS.length}`;
  $('intro-title').textContent = def.intro.title;
  $('intro-text').innerHTML = def.intro.text;
  $('intro-controls').innerHTML = idx === 0 ? controlsHTML() : '';
  show('intro');
}
function controlsHTML() {
  if (mode === 'duo') {
    return `<div class="ctrl-grid"><div class="ctrl nova"><b>Vonk</b><span><kbd>A</kbd><kbd>D</kbd> lopen</span><span><kbd>W</kbd> springen</span><small>Controller 1</small></div>
      <div class="ctrl pip"><b>Plons</b><span><kbd>←</kbd><kbd>→</kbd> lopen</span><span><kbd>↑</kbd> springen</span><small>Controller 2</small></div></div>`;
  }
  return `<div class="ctrl-grid"><div class="ctrl solo"><b>Alleen spelen</b><span><kbd>WASD</kbd> of <kbd>pijltjes</kbd> lopen &amp; springen</span><span><kbd>Tab</kbd> / <kbd>Q</kbd> wissel tussen Vonk en Plons</span><small>Controller: A springen, Y of schouderknop wisselen</small></div></div>`;
}
function beginPlay() { state = 'play'; show(null); }
function restartLevel() { if (L) { loadLevel(levelIndex); state = 'play'; show(null); } }
function pause() { if (state === 'play') { state = 'paused'; show('pause'); } }
function resume() { if (state === 'paused') beginPlay(); }

function levelComplete() {
  state = 'complete';
  const idx = levelIndex;
  save.done[idx] = true;
  save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, idx + 2));
  save.dust[idx] = Math.max(save.dust[idx] || 0, L.dustGot);
  writeSave();
  const last = idx === LEVELS.length - 1;
  $('complete-title').textContent = last ? 'De laatste ster is terug!' : 'Sterrenkaart-fragment hersteld!';
  $('complete-text').textContent = `${L.def.name} — sterrenstof ${L.dustGot}/${L.dustTotal} — ${L.deaths}x dood`;
  $('btn-next').textContent = last ? 'Naar het einde *' : 'Volgend level ▶';
  renderMiniMap($('complete-map'), idx);
  show('complete');
}
function nextLevel() {
  if (levelIndex >= LEVELS.length - 1) startEnding();
  else startLevel(levelIndex + 1);
}

/* sterrenbeeld voor levelselectie */
const CONST_POS = [[8, 70], [17, 52], [27, 64], [36, 42], [46, 56], [52, 30], [61, 46], [69, 22], [77, 40], [84, 18], [91, 34], [88, 62]];
function renderMiniMap(el, highlight) {
  let svg = '<svg viewBox="0 0 100 80" preserveAspectRatio="none">';
  for (let i = 0; i < CONST_POS.length - 1; i++) {
    const [x1, y1] = CONST_POS[i], [x2, y2] = CONST_POS[i + 1];
    const lit = save.done[i] && save.done[i + 1];
    svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${lit ? 'lit' : ''}"/>`;
  }
  svg += '</svg>';
  let html = svg;
  CONST_POS.forEach(([x, y], i) => {
    const cls = (save.done[i] ? 'done' : '') + (i === highlight ? ' new' : '');
    html += `<span class="mini-star ${cls}" style="left:${x}%;top:${(y / 80) * 100}%"></span>`;
  });
  el.innerHTML = html;
}
function renderLevelSelect() {
  const box = $('constellation');
  let svg = '<svg viewBox="0 0 100 80" preserveAspectRatio="none">';
  for (let i = 0; i < CONST_POS.length - 1; i++) {
    const [x1, y1] = CONST_POS[i], [x2, y2] = CONST_POS[i + 1];
    svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${save.done[i] && save.done[i + 1] ? 'lit' : ''}"/>`;
  }
  svg += '</svg>';
  let html = svg;
  LEVELS.forEach((lv, i) => {
    const [x, y] = CONST_POS[i];
    const locked = i + 1 > save.unlocked;
    const total = lv.map.join('').split('').filter((c) => c === 'o' || c === 'q').length;
    const got = save.dust[i] || 0;
    html += `<button class="lvl-star ${save.done[i] ? 'done' : ''} ${locked ? 'locked' : ''}" data-lvl="${i}" style="left:${x}%;top:${(y / 80) * 100}%" ${locked ? 'disabled' : ''}>
      <span class="num">${i + 1}</span><span class="lbl">${locked ? '???' : lv.name}${total && !locked ? ` * ${got}/${total}` : ''}</span></button>`;
  });
  box.innerHTML = html;
  box.querySelectorAll('.lvl-star').forEach((b) => b.addEventListener('click', () => { Sound.play('menu'); startLevel(+b.dataset.lvl); }));
  const done = Object.keys(save.done).length;
  $('levels-progress').textContent = `${done} van ${LEVELS.length} sterren hersteld`;
}

/* einde */
let endingT = 0;
function startEnding() {
  state = 'ending'; endingT = 0; particles = [];
  show('ending');
}
function drawEnding(time, dt) {
  endingT += dt;
  // sterrenbeeld tekenen
  const pts = CONST_POS.map(([x, y]) => [80 + (x / 100) * (W - 160), 30 + (y / 80) * 200]);
  const prog = Math.min(1, endingT / 4) * (pts.length - 1);
  ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(255,224,102,0.8)'; ctx.shadowColor = '#ffe066'; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i <= Math.floor(prog); i++) ctx.lineTo(pts[i][0], pts[i][1]);
  const fi = Math.floor(prog), fr = prog - fi;
  if (fi < pts.length - 1) ctx.lineTo(pts[fi][0] + (pts[fi + 1][0] - pts[fi][0]) * fr, pts[fi][1] + (pts[fi + 1][1] - pts[fi][1]) * fr);
  ctx.stroke(); ctx.shadowBlur = 0;
  pts.forEach(([x, y], i) => {
    const on = i <= prog + 0.01;
    ctx.fillStyle = on ? '#fff6c0' : 'rgba(255,255,255,0.25)';
    ctx.shadowColor = '#ffe066'; ctx.shadowBlur = on ? 16 : 0;
    drawStar(x, y, on ? 9 + Math.sin(time * 3 + i) * 1.5 : 5, on ? 3.5 : 2, 5, time * 0.5 + i);
    ctx.shadowBlur = 0;
  });
  if (Math.random() < 0.25) burst(Math.random() * W, -10, 1, ['#ffe066', '#ff6fb5', '#53e0ff', '#9dff6b', '#fff'], 40, 3, 4, 60);
  // personages vieren op het eiland
  const ix = W / 2, iy = H - 70 + Math.sin(time) * 4;
  const { nova, pip } = menuPlayers || { nova: makePlayer('nova', 0, 0), pip: makePlayer('pip', 0, 0) };
  nova.winT = endingT + 0.7; pip.winT = endingT + 0.9;
  nova.grounded = pip.grounded = true;
  nova.x = ix - 40; nova.y = iy - nova.h - 4; nova.face = 1;
  pip.x = ix + 20; pip.y = iy - pip.h - 4; pip.face = -1;
  drawNova(nova, time); drawPip(pip, time);
  updateParticles(dt); drawParticles();
}

/* ---------------- toetsen voor menu & spel ---------------- */
function focusables() {
  const scr = screens.map((s) => $('scr-' + s)).find((e) => !e.classList.contains('hidden'));
  return scr ? Array.from(scr.querySelectorAll('button:not([disabled])')) : [];
}
function moveFocus(dir) {
  const list = focusables(); if (!list.length) return;
  let i = list.indexOf(document.activeElement);
  i = i < 0 ? 0 : (i + dir + list.length) % list.length;
  list[i].focus(); Sound.play('menu');
}
function backAction() {
  if (state === 'play') pause();
  else if (state === 'paused') resume();
  else if (state === 'menu') {
    const open = screens.find((s) => !$('scr-' + s).classList.contains('hidden'));
    if (open === 'levels' || open === 'help') { show('menu'); }
  }
}
function swapCharacter() {
  if (mode !== 'solo' || state !== 'play') return;
  active = active === 'nova' ? 'pip' : 'nova';
  Sound.play('swap');
  const p = L.players[active];
  burst(p.x + p.w / 2, p.y, 8, ['#fff6c0', '#ffffff'], 60, 0.4);
}
function onKeyDown(e) {
  if (e.repeat) return;
  if (state === 'play') {
    if (e.code === 'Escape' || e.code === 'KeyP') pause();
    else if (e.code === 'KeyR') restartLevel();
    else if (['Tab', 'KeyQ', 'ShiftLeft', 'ShiftRight'].includes(e.code)) swapCharacter();
    else if (e.code === 'KeyM') Sound.setMuted(!save.muted);
    return;
  }
  if (state === 'intro') {
    if (['Enter', 'Space', 'KeyW', 'ArrowUp', 'Escape'].includes(e.code)) { e.preventDefault(); beginPlay(); }
    return;
  }
  if (state === 'paused' && e.code === 'KeyR') { restartLevel(); return; }
  if (e.code === 'Escape') { backAction(); return; }
  if (['ArrowDown', 'ArrowRight', 'KeyS', 'KeyD'].includes(e.code)) moveFocus(1);
  if (['ArrowUp', 'ArrowLeft', 'KeyW', 'KeyA'].includes(e.code)) moveFocus(-1);
}
function handlePadMenus() {
  const p = 0;
  if (state === 'play') {
    if (padPressed(0, 'start') || padPressed(1, 'start')) pause();
    if (padPressed(0, 'select') || padPressed(1, 'select')) restartLevel();
    if (padPressed(0, 'swap')) swapCharacter();
    return;
  }
  if (state === 'intro') { if (padPressed(p, 'jump') || padPressed(p, 'start') || padPressed(1, 'jump')) beginPlay(); return; }
  if (padPressed(p, 'down') || padPressed(p, 'right')) moveFocus(1);
  if (padPressed(p, 'up') || padPressed(p, 'left')) moveFocus(-1);
  if (padPressed(p, 'jump')) { const el = document.activeElement; if (el && el.tagName === 'BUTTON') el.click(); else moveFocus(0); }
  if (padPressed(p, 'back') || padPressed(p, 'start')) backAction();
}

/* ---------------- knoppen ---------------- */
function bind(id, fn) { $(id).addEventListener('click', () => { Sound.unlock(); Sound.play('menu'); fn(); }); }
bind('btn-duo', () => { mode = 'duo'; startLevel(Math.min(save.unlocked, LEVELS.length) - 1); });
bind('btn-solo', () => { mode = 'solo'; startLevel(Math.min(save.unlocked, LEVELS.length) - 1); });
bind('btn-levels', () => { renderLevelSelect(); show('levels'); });
bind('btn-help', () => show('help'));
bind('btn-levels-back', () => show('menu'));
bind('btn-help-back', () => show('menu'));
bind('btn-mode-duo', () => { mode = 'duo'; updateModeButtons(); });
bind('btn-mode-solo', () => { mode = 'solo'; updateModeButtons(); });
bind('btn-intro-go', beginPlay);
bind('btn-resume', resume);
bind('btn-restart', restartLevel);
bind('btn-pause-levels', () => { state = 'menu'; renderLevelSelect(); show('levels'); });
bind('btn-pause-menu', () => { state = 'menu'; show('menu'); });
bind('btn-next', nextLevel);
bind('btn-replay', () => startLevel(levelIndex));
bind('btn-complete-menu', () => { state = 'menu'; renderLevelSelect(); show('levels'); });
bind('btn-ending-menu', () => { state = 'menu'; particles = []; show('menu'); });
bind('btn-mute', () => { Sound.setMuted(!save.muted); updateMute(); });
function updateMute() { $('btn-mute').textContent = save.muted ? 'Geluid: uit' : 'Geluid: aan'; }
function updateModeButtons() {
  $('btn-mode-duo').classList.toggle('sel', mode === 'duo');
  $('btn-mode-solo').classList.toggle('sel', mode === 'solo');
}
updateMute(); updateModeButtons();
$('scr-intro').addEventListener('click', (e) => { if (e.target.id !== 'btn-intro-go') beginPlay(); });

/* ---------------- lus ---------------- */
let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const time = now / 1000;
  readPads();
  handlePadMenus();
  if (state === 'play' && L) {
    acc += dt;
    while (acc >= STEP) { step(STEP); acc -= STEP; }
  } else acc = 0;
  render(time, dt);
  Object.assign(prevKeys, keys);
  requestAnimationFrame(frame);
}
resize();
show('menu');
requestAnimationFrame(frame);

// voor testen in de console
window.__game = { get L() { return L; }, startLevel, render, get state() { return state; }, step, beginPlay };
