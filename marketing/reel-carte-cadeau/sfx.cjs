// Sound design synthétisé, calé sur la timeline de reel.js → sfx.wav (48 kHz stéréo).
// Pas de musique : on ajoute un son tendance directement dans Instagram.
const fs = require("fs");
const path = require("path");

const SR = 48000;
const DUR = 33;
const N = SR * DUR;
const L = new Float32Array(N);
const R = new Float32Array(N);

let seed = 42;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const noise = () => rand() * 2 - 1;

function put(i, v, pan = 0) {
  if (i < 0 || i >= N) return;
  L[i] += v * Math.cos(((pan + 1) * Math.PI) / 4);
  R[i] += v * Math.sin(((pan + 1) * Math.PI) / 4);
}

// Filtre passe-bande / passe-bas (state variable)
function svf() {
  let lp = 0, bp = 0;
  return (x, fc, q = 0.7) => {
    const f = 2 * Math.sin((Math.PI * Math.min(fc, SR / 6)) / SR);
    lp += f * bp;
    const hp = x - lp - q * bp;
    bp += f * hp;
    return { lp, bp, hp };
  };
}

function tap(t0, amp = 0.32) {
  const n = SR * 0.06, f = svf();
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    const v = Math.sin(2 * Math.PI * 2100 * t) * Math.exp(-t / 0.01) * 0.6 + f(noise(), 5000, 0.5).bp * Math.exp(-t / 0.004) * 0.9;
    put(Math.round(t0 * SR) + k, v * amp, 0.1);
  }
}
function key(t0) {
  const n = SR * 0.04, f = svf(), p = 0.85 + rand() * 0.3;
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    const v = Math.sin(2 * Math.PI * 3200 * p * t) * Math.exp(-t / 0.005) * 0.5 + f(noise(), 6500 * p, 0.6).bp * Math.exp(-t / 0.003);
    put(Math.round(t0 * SR) + k, v * 0.13, (rand() - 0.5) * 0.3);
  }
}
function boom(t0, amp = 0.9) {
  const n = SR * 0.7, f = svf();
  let ph = 0;
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    const fr = 42 + 90 * Math.exp(-t / 0.06);
    ph += (2 * Math.PI * fr) / SR;
    const body = Math.sin(ph) * Math.exp(-t / 0.22);
    const click = f(noise(), 1800, 0.8).lp * Math.exp(-t / 0.012) * 0.8;
    const v = Math.tanh((body + click) * 1.6) * amp;
    put(Math.round(t0 * SR) + k, v, 0);
  }
}
function whoosh(t0, d = 0.5, amp = 0.35, pan0 = -0.6, pan1 = 0.6) {
  const n = Math.round(SR * d), f = svf();
  for (let k = 0; k < n; k++) {
    const x = k / n;
    const fc = 300 + 3200 * Math.sin(Math.PI * Math.pow(x, 0.8));
    const env = Math.pow(Math.sin(Math.PI * Math.pow(x, 0.7)), 2);
    const v = f(noise(), fc, 0.35).bp * env * amp * 2.2;
    put(Math.round(t0 * SR) + k, v, lerp(pan0, pan1, x));
  }
}
function riser(t0, d, amp = 0.28) {
  const n = Math.round(SR * d), f = svf();
  let ph = 0;
  for (let k = 0; k < n; k++) {
    const x = k / n;
    const fc = 200 * Math.pow(30, x);
    ph += (2 * Math.PI * (180 + 620 * x * x)) / SR;
    const v = (f(noise(), fc, 0.5).lp * 1.4 + Math.sin(ph) * 0.25) * x * x * amp;
    put(Math.round(t0 * SR) + k, v, Math.sin(x * 12) * 0.3);
  }
}
const SHIMMER_NOTES = [2093, 2349.3, 2637, 3136, 3520, 4186, 4698.6, 5274];
function shimmer(t0, amp = 0.07, count = 9) {
  for (let j = 0; j < count; j++) {
    const fr = SHIMMER_NOTES[Math.floor(rand() * SHIMMER_NOTES.length)];
    const st = t0 + j * 0.028 + rand() * 0.01;
    const pan = rand() * 1.6 - 0.8;
    const n = SR * 0.9;
    for (let k = 0; k < n; k++) {
      const t = k / SR;
      const v = (Math.sin(2 * Math.PI * fr * t) + 0.3 * Math.sin(2 * Math.PI * fr * 2.01 * t)) * Math.exp(-t / 0.28) * Math.min(1, t / 0.003);
      put(Math.round(st * SR) + k, v * amp, pan);
    }
  }
}
function bell(t0, fr, amp = 0.2, dec = 0.7, pan = 0) {
  const n = SR * dec * 4;
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    const v = (Math.sin(2 * Math.PI * fr * t) + 0.35 * Math.sin(2 * Math.PI * fr * 2.76 * t) * Math.exp(-t / 0.12)) * Math.exp(-t / dec) * Math.min(1, t / 0.002);
    put(Math.round(t0 * SR) + k, v * amp, pan);
  }
}
function tick(t0, fr) {
  const n = SR * 0.08;
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    put(Math.round(t0 * SR) + k, Math.sin(2 * Math.PI * fr * t) * Math.exp(-t / 0.018) * 0.22, 0);
  }
}
function pop(t0, amp = 0.28) {
  const n = SR * 0.12;
  let ph = 0;
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    ph += (2 * Math.PI * (320 + 700 * Math.min(1, t / 0.05))) / SR;
    put(Math.round(t0 * SR) + k, Math.sin(ph) * Math.exp(-t / 0.045) * amp, 0.15);
  }
}
const lerp = (a, b, p) => a + (b - a) * p;
const typing = (a, b, s) => {
  const n = [...s].length;
  for (let i = 1; i <= n; i++) key(a + ((b - a) * (i - 0.5)) / n);
};

// ---------- Placement (mêmes temps que reel.js) ----------
// Accroche
[0.046, 0.515, 0.984].forEach((t, i) => boom(Math.max(0, t - 0.01), 0.45 + i * 0.08));
riser(1.45, 0.95);
whoosh(1.95, 0.5, 0.45, 0, 0);
shimmer(2.39, 0.08, 12);
// Révélation : la carte et le montant qui défile
whoosh(2.55, 0.6, 0.25, 0.4, -0.2);
[3.33, 3.8, 4.27, 4.73].forEach((t, i) => tick(t, 1400 + i * 260));
shimmer(3.35, 0.045, 6);
[4.0, 4.1, 4.2].forEach((t) => pop(t, 0.12));
// Téléphone
whoosh(5.7, 0.65, 0.4, 0, 0);
// Taps
[7.45, 9.05, 9.8, 10.42, 11.88, 13.98, 15.45, 18.95, 25.2, 26.22, 27.45].forEach((t) => tap(t));
shimmer(7.5, 0.07, 10);
// Frappe
typing(9.15, 9.45, "Léa");
typing(9.9, 10.25, "Martin");
typing(10.52, 11.15, "lea.martin@exemple.fr");
typing(12.25, 12.55, "24/12/2026");
shimmer(12.6, 0.035, 5);
typing(14.25, 14.95, " Fais-toi plaisir ✨");
// Défilements entre les étapes
[8.6, 11.25, 13.35, 15.0].forEach((t) => whoosh(t, 0.4, 0.12, 0.3, -0.3));
// Paiement validé
whoosh(15.7, 0.4, 0.2, 0, 0);
bell(16.25, 1318.5, 0.18, 0.6, -0.2);
bell(16.34, 1975.5, 0.16, 0.8, 0.2);
shimmer(16.85, 0.07, 12);
// E-mail
whoosh(17.3, 0.45, 0.25, -0.4, 0.4);
bell(17.97, 880, 0.17, 0.5, 0);
bell(18.05, 1318.5, 0.15, 0.9, 0);
whoosh(19.1, 0.5, 0.3, 0, 0);
shimmer(20.45, 0.06, 10);
whoosh(21.35, 0.9, 0.08, -0.2, 0.2);
// DM et réservation
whoosh(23.25, 0.45, 0.28, 0.6, -0.6);
pop(23.55);
pop(24.45);
pop(24.62, 0.2);
whoosh(25.35, 0.45, 0.28, 0.6, -0.6);
typing(26.55, 27.2, "PSS-7K2M-XQ9D");
pop(27.62, 0.3);
shimmer(27.62, 0.07, 12);
bell(27.7, 1568, 0.1, 0.5, 0);
// Fin
whoosh(29.0, 0.55, 0.4, 0, 0);
pop(29.45, 0.25);
boom(29.57, 0.45);
boom(29.8, 0.5);
shimmer(30.25, 0.08, 14);
pop(30.45, 0.22);
shimmer(31.9, 0.04, 6);

// ---------- Mixage + écriture WAV ----------
let peak = 0;
for (let i = 0; i < N; i++) {
  L[i] = Math.tanh(L[i] * 1.1);
  R[i] = Math.tanh(R[i] * 1.1);
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const gain = 0.89 / peak;
const buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0);
buf.writeUInt32LE(36 + N * 4, 4);
buf.write("WAVEfmt ", 8);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36);
buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(L[i] * gain * 32767), 44 + i * 4);
  buf.writeInt16LE(Math.round(R[i] * gain * 32767), 46 + i * 4);
}
const out = process.argv[2] || path.join(__dirname, "sfx.wav");
fs.writeFileSync(out, buf);
console.log("ok →", out, "peak", peak.toFixed(2));
