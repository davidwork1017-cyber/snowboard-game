/* 环境：按地形区随机出现的声音（鸟、落雪、冰裂、冰鸣、树干吱嘎），和几个有位置的持续声源
   （缆车站、支架、山脚小村、冻瀑、旗子、篝火、压雪车）。 */
import { Svf, Spat, Wander, OnePole, bpNorm, clamp, lerp, smooth, TAU } from './core.js';
import { SLOTS, KINDS } from './params.js';
const RATE = 64;
/* 每种鸟一段“怎么叫”的描述，全部用滑音现场生成，不模仿任何录音 */
const BIRDS = {
  tit(V, r, o) { const n = 3 + (r.u() * 4 | 0), f = r.range(4900, 6100), gap = r.range(0.24, 0.31); for (let i = 0; i < n; i++) { V.play('tone', { ...o, dly: i * gap, seg: [[0, f * 1.02, 0], [0.012, f * 1.05, 1], [0.075, f, 0.7], [0.1, f * 0.98, 0]], h2: 0.04 }); V.play('tone', { ...o, dly: i * gap + 0.115, seg: [[0, f * 0.8, 0], [0.012, f * 0.79, 0.85], [0.085, f * 0.74, 0.5], [0.11, f * 0.73, 0]], h2: 0.05 }); } },
  crossbill(V, r, o) { const n = 2 + (r.u() * 5 | 0); let t = 0; for (let i = 0; i < n; i++) { const f = r.range(3000, 3500); V.play('tone', { ...o, dly: t, seg: [[0, f * 0.86, 0], [0.01, f * 1.12, 1], [0.035, f, 0.8], [0.06, f * 0.7, 0]], h2: 0.22, breath: 0.12 }); t += r.range(0.16, 0.27); } },
  chough(V, r, o) { const n = 1 + (r.u() * 2 | 0); for (let i = 0; i < n; i++) { const f = r.range(2500, 3100); V.play('tone', { ...o, dly: i * r.range(0.5, 0.9), seg: [[0, f * 0.95, 0], [0.04, f * 1.12, 1], [0.16, f * 0.98, 0.8], [0.3, f * 0.6, 0]], h2: 0.3, vib: 0.03, vr: 38, am: 0.45, amr: r.range(55, 75), breath: 0.1 }); } },
  nutcracker(V, r, o) { const n = 2 + (r.u() * 3 | 0); let t = 0; for (let i = 0; i < n; i++) { const d = r.range(0.22, 0.34); V.play('burst', { ...o, g: o.g * 1.3, dly: t, f: 1750, f1: 1500, q: 1.7, a: 0.02, h: d * 0.6, d: d * 0.4, dens: 260, grain: 0.75, lump: 1, lumpHz: 62 }); V.play('burst', { ...o, g: o.g * 0.7, dly: t, f: 3100, q: 2.2, a: 0.02, h: d * 0.6, d: d * 0.4, dens: 260, grain: 0.75, lump: 1, lumpHz: 62 }); t += d + r.range(0.12, 0.2); } },
  owl(V, r, o) { const n = 6 + (r.u() * 3 | 0), f = r.range(690, 790); for (let i = 0; i < n; i++) V.play('tone', { ...o, dly: i * 0.215, seg: [[0, f * 0.97, 0], [0.03, f, 0.45 + 0.07 * i], [0.08, f, 0.45 + 0.07 * i], [0.13, f * 0.96, 0]], h2: 0.05, breath: 0.08 }); },
};
class Slot { // 一个定点持续声源
  constructor(fs, r) {
    this.fs = fs; this.r = r; this.sp = new Spat(fs); this.kind = 0; this.g = 0; this.dg = 0; this.lp = new OnePole(0.2); this.lp2 = new OnePole(0.2); this.f = [0, 1, 2, 3].map(() => new Svf()); this.w = [0, 1, 2].map(() => new Wander(r)); this.ph = [0, 0, 0, 0, 0, 0]; this.t = 0; this.nx = 0; this.c = [0, 0, 0]; this.y = 0; this.lo = 0;
  }
  coef(want, az, dist, q, V, P) {
    const fs = this.fs, dt = RATE / fs, r = this.r; if (want !== this.kind) { if (this.g < 1e-4 || this.kind === 0) { this.kind = want; this.t = 0; this.nx = 0.3; this.sp.first = true; this.f.forEach((s) => { s.a = s.b = 0; }); } else q = 0; } this.t += dt; const k = KINDS[this.kind] || 'none', near = 1 / (1 + Math.pow(dist / 14, 1.25)); this.dg = (q * near - this.g) / RATE; if (this.g < 1e-5) this.dg = Math.max(0, this.dg);
    this.sp.set(az, 1); const air = clamp(16000 / (1 + dist / 45), 500, 16000) * lerp(1, 0.3, P.fp * 0.75); this.lp.set(air / fs); this.lp2.set(air * 1.4 / fs); this.name = k; const w = this.w.map((x, i) => x.step([0.4, 2.3, 9][i] * dt)); this.lvl = 1;
    const gg = q * near, ev = (kind, o) => V.play(kind, { bus: 1, world: true, az: az + P.yaw, g: 0.2 * gg, lp: air, send: 0.3, ...o, ...(o.k ? { g: o.k * gg } : {}) });
    if (gg < 1e-4) return;
    if (k === 'station') { this.f[0].set(148 / fs, 3); this.f[1].set(460 * (1 + 0.03 * w[0]) / fs, 1.1); this.f[2].set(1900 / fs, 0.7); if (this.t > this.nx) { this.nx = this.t + r.range(5.5, 7.5); ev('modal', { f: [172, 388, 731, 1210, 2050], t: 0.12, k: 0.5, hard: 0.0016 }); ev('burst', { dly: 0.12, f: 900, f1: 500, q: 0.7, a: 0.05, h: 0.5, d: 0.6, k: 0.16, dens: 900 }); ev('modal', { dly: 0.75, f: [231, 517, 940, 1633], t: 0.09, k: 0.35, hard: 0.0013 }); } } else if (k === 'tower') { this.f[0].set(236 / fs, 2.4); this.f[1].set(1180 / fs, 1.4); this.f[2].set(3100 / fs, 2); if (this.t > this.nx) { this.nx = this.t + r.range(6, 8.5); const n = 6; for (let i = 0; i < n; i++) ev('modal', { dly: i * 0.082 + r.range(0, 0.008), f: [293, 655, 1130, 1940], t: 0.055, k: 0.42 * r.range(0.7, 1), hard: 0.0012 }); } } else if (k === 'village') { this.f[0].set(330 / fs, 0.6); this.f[1].set(820 / fs, 1); if (this.t > this.nx) { this.nx = this.t + r.range(45, 95); if (P.day > 0.3) { const n = 3 + (r.u() * 4 | 0); for (let i = 0; i < n; i++) ev('modal', { dly: i * 1.62 + r.range(0, 0.03), f: [262, 524, 623, 786, 1048, 1310, 1572, 2096], t: [6.5, 5, 3.4, 2.6, 2.2, 1.4, 1.1, 0.7], a: [0.4, 0.75, 0.55, 0.35, 0.6, 0.2, 0.22, 0.12], k: 0.5, hard: 0.0012, rnd: 0.0, send: 0.7 }); } } } else if (k === 'icefall') { this.f[0].set(2600 * (1 + 0.1 * w[0]) / fs, 0.9); this.f[1].set(620 / fs, 0.8); if (this.t > this.nx) { this.nx = this.t + r.range(3, 11); const n = 2 + (r.u() * 6 | 0); let t = 0; for (let i = 0; i < n; i++) { t += r.range(0.03, 0.22); const f = r.range(2300, 5200); ev('modal', { dly: t, f: [f, f * 1.51, f * 2.27], t: 0.09, k: 0.13 * r.range(0.3, 1), hard: 0.0003, send: 0.6 }); } } } else if (k === 'fire') { this.f[0].set(210 / fs, 0.7); this.f[1].set(1300 / fs, 0.6); if (this.t > this.nx) { this.nx = this.t - Math.log(r.u() + 1e-6) * 0.16; ev('burst', { f: r.range(900, 3800), q: 0.9, a: 0.0006, d: r.range(0.006, 0.03), k: 0.5 * r.u(), dens: 6000, grain: 0.3, send: 0.05 }); } } else if (k === 'flag') { this.f[0].set((420 + 220 * w[1]) / fs, 0.7); this.lvl = smooth(1, 14, P.amb) * Math.pow(Math.max(0, 0.45 + 0.9 * w[2]), 1.5); if (this.t > this.nx) { this.nx = this.t + r.range(0.15, 1.6) / (0.4 + P.amb / 10); ev('burst', { f: r.range(700, 1300), f1: 500, q: 0.6, a: 0.002, d: 0.05, k: 0.35 * smooth(3, 15, P.amb) * r.u(), dens: 4000, grain: 0.2 }); } } else if (k === 'rider') { this.f[0].set(700 / fs, 0.4); this.f[1].set(2600 / fs, 0.5); this.lvl = Math.max(0.05, 0.6 + 0.6 * w[0] + 0.25 * w[2]); } else if (k === 'groomer') { this.f[0].set(95 / fs, 1.4); this.f[1].set(620 / fs, 0.7); }
  }
  tick(L, R, S, i) {
    this.g += this.dg; if (this.g < 1e-6) return; const r = this.r, fs = this.fs, n = r.n() * 1.732, f = this.f, ph = this.ph; let y = 0; const osc = (j, hz) => { ph[j] += hz / fs; if (ph[j] >= 1) ph[j] -= 1; return ph[j]; };
    switch (this.name) {
      case 'station': { const a = osc(0, 49.4), b = osc(1, 24.7), c = osc(2, 311 + 2 * this.w[0].b); y = 0.10 * Math.sin(TAU * a) + 0.08 * Math.sin(TAU * 2 * a + 1) + 0.045 * Math.sin(TAU * 3 * a) + 0.03 * Math.sin(TAU * 6 * a) + 0.035 * Math.sin(TAU * c) * (1 + 0.4 * Math.sin(TAU * b)) + 0.012 * Math.sin(TAU * 2 * c); f[0].tick(n); f[1].tick(n); f[2].tick(n); y += f[0].bp * 1.6 + f[1].bp * 0.55 * (1 + 0.35 * Math.sin(TAU * b)) + f[2].bp * 0.09; break; }
      case 'tower': { const a = osc(0, 10.6); f[0].tick(n); f[1].tick(n); f[2].tick(n); const m = 0.7 + 0.5 * Math.pow(0.5 + 0.5 * Math.sin(TAU * a), 3); y = f[0].bp * 0.9 * m + f[1].bp * 0.2 * m + f[2].bp * 0.05; break; }
      case 'village': { f[0].tick(n); f[1].tick(n); const a = osc(0, 0.11); y = f[0].lp * 0.35 + f[1].bp * 0.10 * (1 + 0.5 * Math.sin(TAU * a)); break; }
      case 'icefall': f[0].tick(n); f[1].tick(n); y = f[0].bp * 0.02 + f[1].bp * 0.03; break;
      case 'fire': f[0].tick(n); f[1].tick(n); y = f[0].lp * 0.35 + f[1].bp * 0.05; break;
      case 'flag': f[0].tick(n); y = f[0].bp * 1.4 * this.lvl; break;
      case 'rider': f[0].tick(n); f[1].tick(n); y = (f[0].bp * 0.8 + f[1].bp * 0.55) * this.lvl; break;
      case 'groomer': { const a = osc(0, 31.5), b = osc(1, 15.75), c = osc(2, 8.3); f[0].tick(n); f[1].tick(n); y = 0.25 * Math.sin(TAU * a + 0.8 * Math.sin(TAU * b)) + 0.14 * Math.sin(TAU * 2 * a + 0.4) + 0.08 * Math.sin(TAU * 4 * a) + f[0].bp * 1.6 + f[1].bp * 0.6 * (0.6 + 0.4 * Math.sin(TAU * c)); break; }
    }
    y = this.lp2.tick(this.lp.tick(y)) * this.g * 0.6; this.sp.tick(y); L[i] += this.sp.l; R[i] += this.sp.r; S[i] += y * 0.22;
  }
}
export class Ambience {
  constructor(fs, rng, voices) { this.fs = fs; this.r = rng; this.V = voices; this.k = 0; this.slots = Array.from({ length: SLOTS }, () => new Slot(fs, rng)); this.next = { bird: 0.5, snow: 0.7, crack: 0.5, ping: 0.5, creak: 0.6, owl: 0.5 }; this.t = 0; this.bird = null; }
  due(k, rate, dt) { this.next[k] -= dt * rate; if (this.next[k] > 0) return false; this.next[k] = -Math.log(this.r.u() + 1e-4) + 0.35; return true; }
  _coef(P, wind) {
    const dt = RATE / this.fs, r = this.r, V = this.V; for (let i = 0; i < SLOTS; i++) this.slots[i].coef(P['k' + i] | 0, P['a' + i], Math.max(1, P['d' + i]), i < this.maxSlots ? P['q' + i] : 0, V, P);
    const quiet = smooth(11, 3, wind) * (1 - 0.8 * P.snowfall), dull = lerp(1, 0.55, P.fp), W = () => ({ bus: 1, world: true, az: r.n() * Math.PI });
    const wood = clamp(P.r_forest + 0.45 * P.trees + 0.3 * P.r_resort + 0.25 * P.r_lake), high = clamp(P.r_summit + 0.8 * P.r_cliffs + 0.35 * P.r_canyon + 0.3 * P.r_glacier);
    if (this.due('bird', quiet * smooth(0.25, 0.7, P.day) * (0.24 * wood + 0.05 * high), dt)) { const pool = high > wood ? ['chough', 'chough', 'nutcracker'] : ['tit', 'tit', 'crossbill', 'nutcracker'], k = r.pick(pool), d = r.range(0.25, 1); if (!this.bird || r.u() < 0.45) this.bird = { az: r.n() * Math.PI, d }; const b = this.bird; BIRDS[k](V, r, { ...W(), az: b.az, g: 0.05 * dull * lerp(1, 0.3, b.d), send: lerp(0.35, 0.9, b.d) * 0.7, lp: lerp(11000, 4500, b.d) * dull }); }
    if (this.due('owl', quiet * smooth(0.3, 0.08, P.day) * 0.03 * wood, dt)) BIRDS.owl(V, r, { ...W(), g: 0.032 * dull, send: 0.6, lp: 3000 });
    if (this.due('snow', wood * (0.05 + 0.10 * smooth(3, 12, wind)) * (0.4 + P.day * 0.6), dt)) { const o = W(), g = r.range(0.35, 1) * dull; for (let i = 0; i < 3; i++) V.play('burst', { ...o, dly: i * r.range(0.12, 0.3), f: r.range(900, 1800), f1: 700, q: 0.5, a: 0.05, d: 0.35, g: 0.028 * g, dens: 420, grain: 0.8, lump: 1, send: 0.2 }); V.play('burst', { ...o, dly: 0.45 + r.u() * 0.3, f: 330, f1: 170, q: 0.6, a: 0.006, d: 0.22, g: 0.11 * g, dens: 1800, grain: 0.3, send: 0.25 }); }
    if (this.due('creak', P.trees * smooth(4, 13, wind) * 0.12, dt)) { const o = W(), f = r.range(170, 330); V.play('tone', { ...o, seg: [[0, f, 0], [0.12, f * 1.06, 1], [0.35, f * 0.95, 0.7], [0.6, f * 1.1, 0]], h2: 0.6, am: 0.85, amr: r.range(18, 34), vib: 0.02, vr: 12, breath: 0.35, g: 0.032 * dull, send: 0.4, lp: 2600 }); }
    if (this.due('crack', P.r_glacier * 0.075, dt)) { const o = W(), a = r.range(0.4, 1) * dull, f = r.range(0.8, 1.25); V.play('modal', { ...o, f: [310 * f, 740 * f, 1420 * f, 2650 * f], t: 0.06, g: 0.42 * a, hard: 0.0008, noise: 0.8, send: 0.9, lp: 5000 }); if (r.u() < 0.6) V.play('modal', { ...o, dly: r.range(0.05, 0.22), f: [270 * f, 690 * f, 1210 * f], t: 0.045, g: 0.24 * a, hard: 0.0011, send: 0.9, lp: 4000 }); V.play('thump', { ...o, dly: 0.03, f: 74, f1: 34, d: r.range(0.5, 1.1), a: 0.03, g: 0.34 * a, send: 0.8 }); }
    if (this.due('ping', P.r_lake * (0.05 + 0.05 * smooth(-4, -14, P.temp) + 0.05 * (1 - P.day)), dt)) { // 湖面冰鸣：弯曲波高频先到，所以是一声向下滑的“咻”
      const o = W(), f = r.range(900, 1900), d = r.range(0.35, 0.9); V.play('tone', { ...o, seg: [[0, f * 2.6, 0], [0.012, f * 1.7, 1], [0.1, f * 0.62, 0.55], [d * 0.6, f * 0.3, 0.25], [d, f * 0.2, 0]], h2: 0.1, breath: 0.12, g: 0.05 * dull, send: 0.95, lp: 5200 }); if (r.u() < 0.5) V.play('thump', { ...o, f: 92, f1: 47, d: 0.5, a: 0.02, g: 0.12 * dull, send: 0.8 });
    }
  }
  render(P, wind, L, R, S, n0, n) { // 按 32 的整块来；没在响的声源直接跳过
    if (this.k === 0) this._coef(P, wind); this.k = (this.k + n) % RATE;
    for (let j = 0; j < SLOTS; j++) { const s = this.slots[j]; if (s.g < 1e-6 && s.dg <= 0) continue; for (let i = n0; i < n0 + n; i++) s.tick(L, R, S, i); }
  }
}
