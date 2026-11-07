// Musique originale du reel (pop-house 128 BPM, fa# mineur / la majeur), synthétisée → music.wav.
// La grille est calée sur la vidéo : drop au flash rose (2,39 s), break sur la notification,
// re-drop à l'ouverture de l'e-mail, dernier drop sur le logo.
const fs = require("fs");
const path = require("path");

const SR = 48000;
const DUR = 33;
const N = SR * DUR;
const BPM = 128;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;
const S16 = BEAT / 4;
const T0 = 2.39; // premier temps du drop
const at = (bar, step = 0) => T0 + bar * BAR + step * S16;

const DRY_L = new Float32Array(N), DRY_R = new Float32Array(N);
const MUS_L = new Float32Array(N), MUS_R = new Float32Array(N);
const ARP_L = new Float32Array(N), ARP_R = new Float32Array(N);
const REV_IN = new Float32Array(N);
const duck = new Float32Array(N).fill(1);

let seed = 1234;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const noise = () => rand() * 2 - 1;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const panL = (p) => Math.cos(((p + 1) * Math.PI) / 4);
const panR = (p) => Math.sin(((p + 1) * Math.PI) / 4);

function svf() {
  let lp = 0, bp = 0;
  return (x, fc, q = 0.7) => {
    const f = 2 * Math.sin((Math.PI * Math.min(Math.max(fc, 20), SR / 6.5)) / SR);
    lp += f * bp;
    const hp = x - lp - q * bp;
    bp += f * hp;
    return { lp, bp, hp };
  };
}
function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}

// ---------- Batterie ----------
function kick(t, amp = 1) {
  const i0 = Math.round(t * SR);
  let ph = 0;
  for (let k = 0; k < SR * 0.5; k++) {
    const i = i0 + k; if (i < 0 || i >= N) continue;
    const tt = k / SR;
    ph += (2 * Math.PI * (47 + 120 * Math.exp(-tt / 0.03) + 40 * Math.exp(-tt / 0.005))) / SR;
    const env = Math.exp(-tt / 0.26) * Math.min(1, tt / 0.001);
    const v = Math.tanh(2.4 * Math.sin(ph) * env) * 0.85 + noise() * Math.exp(-tt / 0.0025) * 0.25;
    DRY_L[i] += v * amp; DRY_R[i] += v * amp;
  }
  for (let k = 0; k < SR * 0.35; k++) {
    const i = i0 + k; if (i >= N) break;
    duck[i] = Math.min(duck[i], 1 - 0.78 * Math.exp(-k / SR / 0.085));
  }
}
function clap(t, amp = 0.5, pan = 0) {
  const i0 = Math.round(t * SR), f = svf();
  for (let k = 0; k < SR * 0.35; k++) {
    const i = i0 + k; if (i < 0 || i >= N) continue;
    const tt = k / SR;
    let env = 0;
    for (const o of [0, 0.009, 0.019]) if (tt >= o) env += Math.exp(-(tt - o) / 0.0045);
    if (tt > 0.024) env += 0.7 * Math.exp(-(tt - 0.024) / 0.11);
    const v = f(noise(), 1400, 0.45).bp * env * amp * 5;
    DRY_L[i] += v * panL(pan); DRY_R[i] += v * panR(pan);
    REV_IN[i] += v * 0.35;
  }
}
function hat(t, amp = 0.1, dec = 0.022, pan = 0) {
  const i0 = Math.round(t * SR), f = svf();
  for (let k = 0; k < SR * dec * 7; k++) {
    const i = i0 + k; if (i < 0 || i >= N) continue;
    const tt = k / SR;
    const v = f(noise(), 8200, 0.6).hp * Math.exp(-tt / dec) * amp;
    DRY_L[i] += v * panL(pan); DRY_R[i] += v * panR(pan);
  }
}
function crash(t, amp = 0.22) {
  const i0 = Math.round(t * SR), fl = svf(), fr = svf();
  for (let k = 0; k < SR * 2.4; k++) {
    const i = i0 + k; if (i < 0 || i >= N) continue;
    const tt = k / SR;
    const env = Math.exp(-tt / 0.75) * Math.min(1, tt / 0.002);
    DRY_L[i] += fl(noise(), 6500, 0.5).hp * env * amp;
    DRY_R[i] += fr(noise(), 6500, 0.5).hp * env * amp;
  }
}
function snareRoll(t0, t1, from = 0.08, to = 0.5) {
  // 8es puis 16es, crescendo
  for (let t = t0; t < t1 - 1e-6; ) {
    const p = (t - t0) / (t1 - t0);
    clap(t, from + (to - from) * p * p, (rand() - 0.5) * 0.4);
    t += p < 0.5 ? BEAT / 2 : S16;
  }
}

// ---------- Synthés ----------
function synth(notes, t, dur, o) {
  const {
    amp = 0.1, voices = 7, detune = 0.18, spread = 0.8, fc0 = 600, fcEnv = 3000, fcDec = 0.15, fcEnd = null,
    q = 0.6, att = 0.004, ampDec = 0, rel = 0.08, bus = "mus", sub = 0, square = 0,
  } = o;
  const i0 = Math.round(t * SR);
  const len = Math.round((dur + rel * 6) * SR);
  const L = bus === "arp" ? ARP_L : MUS_L, R = bus === "arp" ? ARP_R : MUS_R;
  for (const m of notes) {
    const base = mtof(m);
    const vs = [];
    for (let v = 0; v < voices; v++) {
      const x = voices === 1 ? 0 : (v / (voices - 1)) * 2 - 1;
      vs.push({ f: base * Math.pow(2, (x * detune) / 12), ph: rand(), pan: x * spread });
    }
    const fl = svf(), fr = svf();
    let sp = 0;
    for (let k = 0; k < len; k++) {
      const i = i0 + k; if (i < 0 || i >= N) continue;
      const tt = k / SR;
      let a = tt < att ? tt / att : ampDec ? Math.exp(-(tt - att) / ampDec) : 1;
      if (tt > dur) a *= Math.exp(-(tt - dur) / rel);
      if (a < 1e-4 && tt > att) break;
      let l = 0, r = 0;
      for (const vo of vs) {
        const dt = vo.f / SR;
        vo.ph += dt; if (vo.ph >= 1) vo.ph -= 1;
        let s = 2 * vo.ph - 1 - blep(vo.ph, dt);
        if (square) {
          let p2 = vo.ph + 0.5; if (p2 >= 1) p2 -= 1;
          s = s * (1 - square) + (s - (2 * p2 - 1 - blep(p2, dt))) * 0.5 * square;
        }
        l += s * panL(vo.pan); r += s * panR(vo.pan);
      }
      const norm = 1 / Math.sqrt(voices);
      const fc = fcEnd != null ? fc0 + (fcEnd - fc0) * Math.min(1, tt / dur) : fc0 + fcEnv * Math.exp(-tt / fcDec);
      let ol = fl(l * norm, fc, q).lp, or = fr(r * norm, fc, q).lp;
      if (sub) {
        sp += (2 * Math.PI * base * 0.5) / SR;
        ol += Math.sin(sp) * sub; or += Math.sin(sp) * sub;
      }
      L[i] += ol * a * amp; R[i] += or * a * amp;
    }
  }
}

// ---------- Harmonie ----------
// fa#m – ré – la – mi (vi–IV–I–V en la majeur)
const CHORDS = [
  { pad: [57, 61, 66], bass: 42, arp: [66, 69, 73, 78] },
  { pad: [57, 62, 66], bass: 38, arp: [66, 69, 74, 78] },
  { pad: [57, 61, 64], bass: 45, arp: [64, 69, 73, 76] },
  { pad: [56, 59, 64], bass: 40, arp: [64, 68, 71, 76] },
];
const LEAD = [
  [[0, 73], [3, 76], [6, 78], [10, 76], [12, 73]],
  [[0, 74], [3, 73], [6, 74], [10, 78], [13, 76]],
  [[0, 76], [3, 73], [6, 69], [8, 71], [10, 73]],
  [[0, 71], [3, 73], [6, 76], [10, 80], [12, 78]],
];

const stab = (c, t, amp = 0.3, fc0 = 700) =>
  synth(c.pad.concat(c.pad[0] + 12), t, 0.16, { amp, voices: 7, fc0, fcEnv: 3600, fcDec: 0.09, ampDec: 0.16, rel: 0.06 });
const bass = (c, t, amp = 0.34, oct = 0) =>
  synth([c.bass + oct], t, 0.17, { amp, voices: 2, detune: 0.08, spread: 0.2, fc0: 220, fcEnv: 1500, fcDec: 0.05, q: 0.9, ampDec: 0.22, rel: 0.03, sub: 0.55 });
const arpNote = (m, t, amp = 0.07) =>
  synth([m], t, 0.08, { amp, voices: 2, detune: 0.1, spread: 0.5, fc0: 900, fcEnv: 4200, fcDec: 0.07, ampDec: 0.11, rel: 0.05, bus: "arp", square: 0.6 });
const leadNote = (m, t, d, amp = 0.15) =>
  synth([m, m + 12], t, d, { amp, voices: 3, detune: 0.14, spread: 0.6, fc0: 1200, fcEnv: 3800, fcDec: 0.12, ampDec: 0.3, rel: 0.12, bus: "arp", square: 0.35 });
const pad = (c, t, d, fc0, fcEnd, amp = 0.22) =>
  synth(c.pad.concat(c.pad[1] + 12), t, d, { amp, voices: 7, detune: 0.22, fc0, fcEnd, att: 0.25, rel: 0.5 });

function fullBar(b, { arp = false, lead = false, hats = 1, stabs = true, fill = false } = {}) {
  const c = CHORDS[((b % 4) + 4) % 4];
  for (let beat = 0; beat < 4; beat++) {
    if (!(fill && beat === 3)) kick(at(b, beat * 4), 0.85);
    if (beat % 2 === 1) clap(at(b, beat * 4), 0.42);
    hat(at(b, beat * 4 + 2), 0.17 * hats, 0.09, 0.15); // charleston ouverte sur le contretemps
    for (const s of [1, 3]) hat(at(b, beat * 4 + s), 0.085 * hats, 0.018, s === 1 ? -0.35 : 0.35);
    bass(c, at(b, beat * 4 + 2), 0.34, beat === 3 ? 12 : 0);
  }
  if (stabs) for (const s of [0, 3, 6, 10, lead ? 99 : 13]) if (s < 16) stab(c, at(b, s), lead ? 0.22 : 0.3);
  if (arp) for (let s = 0; s < 16; s++) arpNote(c.arp[[0, 1, 2, 3, 2, 1, 3, 2][s % 8]] + 12 * (s >= 8 ? 1 : 0) - 12, at(b, s), lead ? 0.06 : 0.1);
  if (lead) LEAD[((b % 4) + 4) % 4].forEach(([s, m], j, arr) => leadNote(m, at(b, s), ((arr[j + 1]?.[0] ?? 16) - s) * S16 * 0.8));
  if (fill) {
    for (let s = 12; s < 16; s++) clap(at(b, s), 0.22 + 0.06 * (s - 12));
  }
}

// ---------- Arrangement ----------
// Intro (accroche) : impacts sur les mots + stabs filtrés qui s'ouvrent jusqu'au drop
[0.046, 0.515, 0.984].forEach((t, i) => {
  kick(t, 0.9);
  stab(CHORDS[0], t, 0.26 + i * 0.04, 600 + i * 500);
});
for (let s = 0; s < 6; s++) {
  const t = 0.984 + BEAT / 2 + (s * BEAT) / 2;
  stab(CHORDS[3], t, 0.2 + s * 0.045, 600 + s * 700);
}
snareRoll(1.453, T0 - 0.06, 0.32, 1.15);
pad(CHORDS[3], 0.5, T0 - 0.55, 300, 4200, 0.24);
for (let s = 0; s < 8; s++) hat(1.453 + s * S16 * 2, 0.05 + s * 0.012, 0.03);

// Drop A (révélation + parcours d'achat)
crash(at(0));
for (let b = 0; b < 8; b++) fullBar(b, { arp: b >= 4, fill: b === 7 });

// Break : la notification arrive
pad(CHORDS[0], at(8), BAR - 0.1, 400, 5200, 0.26);
for (let s = 0; s < 16; s += 2) arpNote(CHORDS[0].arp[(s / 2) % 4], at(8, s), 0.06 + s * 0.006);
snareRoll(at(8, 8), at(9), 0.06, 0.48);
kick(at(8), 0.8);

// Drop B (e-mail, DM, code)
crash(at(9));
for (let b = 9; b < 14; b++) fullBar(b, { arp: true, lead: b >= 9 && b <= 12, hats: 1.15, fill: b === 13 });

// Mini-break avant la fin, puis dernier drop sur le logo
pad(CHORDS[2], at(14), BAR / 2 - 0.05, 500, 4500, 0.24);
snareRoll(at(14, 4), at(14, 8), 0.1, 0.5);
crash(at(14, 8));
for (let beat = 2; beat < 4; beat++) {
  kick(at(14, beat * 4), 1);
  if (beat === 3) clap(at(14, beat * 4), 0.45);
  hat(at(14, beat * 4 + 2), 0.13, 0.09);
  bass(CHORDS[2], at(14, beat * 4 + 2));
}
stab(CHORDS[2], at(14, 8), 0.18);
stab(CHORDS[2], at(14, 11), 0.15);
fullBar(15, { arp: true, hats: 1.15 });
// Accord final (la majeur) qui résonne jusqu'à la fin
kick(at(16), 1);
crash(at(16), 0.26);
synth([57, 61, 64, 69, 73], at(16), 0.5, { amp: 0.13, voices: 7, fc0: 900, fcEnv: 3800, fcDec: 0.25, ampDec: 0.6, rel: 0.3 });
synth([33], at(16), 0.4, { amp: 0.3, voices: 1, fc0: 200, fcEnv: 800, fcDec: 0.1, ampDec: 0.5, rel: 0.2, sub: 0.6 });

// ---------- Effets : réverb (Freeverb simplifié) + delay ping-pong ----------
function reverb(inp, offset) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((x) => {
    const n = Math.round(((x + offset) * SR) / 44100);
    return { b: new Float32Array(n), i: 0, s: 0 };
  });
  const aps = [556, 441, 341, 225].map((x) => ({ b: new Float32Array(Math.round(((x + offset) * SR) / 44100)), i: 0 }));
  const out = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    let y = 0;
    for (const c of combs) {
      const o = c.b[c.i];
      c.s = o * 0.72 + c.s * 0.28;
      c.b[c.i] = inp[n] + c.s * 0.83;
      c.i = (c.i + 1) % c.b.length;
      y += o;
    }
    for (const a of aps) {
      const o = a.b[a.i];
      a.b[a.i] = y + o * 0.5;
      a.i = (a.i + 1) % a.b.length;
      y = o - y;
    }
    out[n] = y * 0.12;
  }
  return out;
}
for (let n = 0; n < N; n++) {
  MUS_L[n] *= duck[n]; MUS_R[n] *= duck[n];
  const d2 = 0.55 + 0.45 * duck[n];
  ARP_L[n] *= d2; ARP_R[n] *= d2;
  REV_IN[n] += (MUS_L[n] + MUS_R[n]) * 0.12 + (ARP_L[n] + ARP_R[n]) * 0.25;
}
const RL = reverb(REV_IN, 0), RR = reverb(REV_IN, 23);
const D = Math.round(0.75 * BEAT * SR), FB = 0.38;
const YL = new Float32Array(N), YR = new Float32Array(N);
for (let n = D; n < N; n++) {
  const x = (ARP_L[n - D] + ARP_R[n - D]) * 0.5;
  YL[n] = x + FB * YR[n - D];
  YR[n] = FB * YL[n - D];
}

// ---------- Master ----------
const OUT_L = new Float32Array(N), OUT_R = new Float32Array(N);
let peak = 0;
const hpL = svf(), hpR = svf();
for (let n = 0; n < N; n++) {
  let l = DRY_L[n] + MUS_L[n] + ARP_L[n] + RL[n] * 0.9 + YL[n] * 0.32;
  let r = DRY_R[n] + MUS_R[n] + ARP_R[n] + RR[n] * 0.9 + YR[n] * 0.32;
  l = hpL(l, 28, 0.7).hp; r = hpR(r, 28, 0.7).hp;
  l = Math.tanh(l * 1.15); r = Math.tanh(r * 1.15);
  // fondu des 120 dernières ms
  const fade = Math.min(1, (N - n) / (SR * 0.12));
  OUT_L[n] = l * fade; OUT_R[n] = r * fade;
  peak = Math.max(peak, Math.abs(l), Math.abs(r));
}
const gain = 0.89 / peak;
const buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write("WAVEfmt ", 8);
buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(N * 4, 40);
for (let n = 0; n < N; n++) {
  buf.writeInt16LE(Math.round(OUT_L[n] * gain * 32767), 44 + n * 4);
  buf.writeInt16LE(Math.round(OUT_R[n] * gain * 32767), 46 + n * 4);
}
const out = process.argv[2] || path.join(__dirname, "music.wav");
fs.writeFileSync(out, buf);
console.log("ok →", out, "peak", peak.toFixed(2));
