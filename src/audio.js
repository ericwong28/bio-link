// 全部音效用 WebAudio 实时合成，不含任何第三方采样
let ctx, out, verb; let muted = false;

export function unlock() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain(); out.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor(); out.connect(comp).connect(ctx.destination);
    // 短混响：给水晶质感的铃音一点空间
    const n = ctx.sampleRate * 1.1, ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2; }
    verb = ctx.createConvolver(); verb.buffer = ir; const wet = ctx.createGain(); wet.gain.value = 0.2; verb.connect(wet).connect(out);
  }
  if (ctx.state !== 'running') ctx.resume();
}
export const setMuted = (m) => { muted = m; };
export const isMuted = () => muted;

function env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function tone(f, { at = 0, d = 0.3, a = 0.003, v = 0.2, type = 'sine', to, wet = true } = {}) {
  if (f > 18000) return; // 超出可听范围的泛音
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + d); env(g, t, a, v, d); o.connect(g); g.connect(out); if (wet) g.connect(verb); o.start(t); o.stop(t + a + d + 0.05);
}
const bell = (f, o = {}) => { const v = o.v ?? 0.16, d = o.d ?? 0.7; tone(f, { ...o, v, d }); tone(f * 2.756, { ...o, v: v * 0.35, d: d * 0.45 }); tone(f * 5.404, { ...o, v: v * 0.14, d: d * 0.22 }); };
function noise({ at = 0, d = 0.25, v = 0.15, f = 3000, to, q = 1, type = 'bandpass', a = 0.004 } = {}) {
  const t = ctx.currentTime + at, n = Math.ceil(ctx.sampleRate * (d + a + 0.05)), b = ctx.createBuffer(1, n, ctx.sampleRate), c = b.getChannelData(0);
  for (let i = 0; i < n; i++) c[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t);
  if (to) fl.frequency.exponentialRampToValueAtTime(to, t + d); env(g, t, a, v, d); s.connect(fl).connect(g); g.connect(out); g.connect(verb); s.start(t);
}

const FX = {
  start() { tone(110, { d: 1.6, v: 0.16, to: 880, type: 'sawtooth', a: 0.4 }); noise({ d: 1.7, v: 0.12, f: 300, to: 7000, a: 0.5 }); [523, 784, 1047, 1568].forEach((f, i) => bell(f, { at: 1.1 + i * 0.07, d: 1.2 })); },
  open() { noise({ d: 0.22, v: 0.07, f: 1800, to: 7500 }); [1319, 1760, 2637].forEach((f, i) => bell(f, { at: i * 0.055, d: 0.75, v: 0.13 })); },
  row(i = 0) { tone(1400 + i * 130, { d: 0.05, v: 0.035, type: 'triangle' }); },
  close() { [2093, 1568, 1047].forEach((f, i) => bell(f, { at: i * 0.045, d: 0.35, v: 0.1 })); noise({ d: 0.18, v: 0.05, f: 6000, to: 1200 }); },
  hover() { tone(2350, { d: 0.055, v: 0.075, type: 'triangle' }); tone(4700, { d: 0.03, v: 0.025 }); },
  sub() { bell(1568, { d: 0.3, v: 0.09 }); bell(2349, { at: 0.05, d: 0.4, v: 0.09 }); },
  select() { bell(1175, { d: 0.35, v: 0.14 }); bell(1760, { at: 0.07, d: 0.7, v: 0.15 }); },
  place() { tone(160, { d: 0.32, v: 0.34, to: 55, wet: false }); [784, 1175, 1568, 2349].forEach((f, i) => bell(f, { at: 0.05 + i * 0.08, d: 1, v: 0.1 })); noise({ d: 0.9, v: 0.05, f: 900, to: 9000, a: 0.25 }); },
  grab() { tone(420, { d: 0.09, v: 0.17, to: 720, type: 'triangle' }); noise({ d: 0.05, v: 0.07, f: 2600 }); },
  drop() { tone(620, { d: 0.11, v: 0.14, to: 330, type: 'triangle' }); },
  snap() { noise({ d: 0.045, v: 0.2, f: 3800, q: 2 }); bell(1976, { at: 0.02, d: 0.4, v: 0.12 }); },
  burst() { noise({ d: 0.55, v: 0.16, f: 500, to: 6500, a: 0.02 }); tone(90, { d: 0.45, v: 0.28, to: 240, wet: false }); [988, 1319, 1661, 1976, 2637].forEach((f, i) => bell(f, { at: 0.06 + i * 0.045, d: 0.55, v: 0.075 })); },
  gather() { noise({ d: 0.42, v: 0.13, f: 6000, to: 500, a: 0.16 }); [2637, 1976, 1319].forEach((f, i) => bell(f, { at: i * 0.05, d: 0.3, v: 0.07 })); tone(200, { at: 0.36, d: 0.22, v: 0.3, to: 70, wet: false }); noise({ at: 0.36, d: 0.05, v: 0.17, f: 3400 }); },
  shatter() { noise({ d: 0.5, v: 0.17, f: 7000, to: 3200, q: 0.6 }); for (let i = 0; i < 14; i++) bell(1800 + Math.random() * 4200, { at: Math.random() * 0.38, d: 0.28 + Math.random() * 0.35, v: 0.045 }); },
  zoomOn() { tone(880, { d: 0.12, v: 0.09, to: 1320 }); },
  tick(r = 1) { tone(500 * Math.min(4, Math.max(0.6, r)), { d: 0.03, v: 0.055, type: 'triangle', wet: false }); },
  lub() { tone(72, { d: 0.13, v: 0.22, to: 42, wet: false }); tone(95, { at: 0.24, d: 0.09, v: 0.14, to: 60, wet: false }); },
  error() { tone(330, { d: 0.12, v: 0.12, type: 'square' }); tone(262, { at: 0.13, d: 0.2, v: 0.12, type: 'square' }); },
};
export function sfx(name, arg) { if (!ctx || muted || ctx.state !== 'running') return; try { FX[name](arg); } catch (e) { console.warn('[sfx]', name, e); } }
