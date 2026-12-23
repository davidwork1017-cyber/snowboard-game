/* 混响、动态和限幅。混响是 8 路反馈延迟网络加几路离散回声：
   树林短而闷，峡谷长且有明显的墙面回声，开阔地几乎没有混响，只有很远的山回声。 */
import { OnePole, Svf, clamp, lerp, TAU } from './core.js';
const TIMES = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0617, 0.0691, 0.0797];
export class Reverb {
  constructor(fs) {
    this.fs = fs; const len = (t) => Math.ceil(t * fs); this.d = TIMES.map((t) => ({ b: new Float32Array(len(t)), i: 0, y: 0 })); this.y = new Float64Array(8); this.g = new Float64Array(8); this.tg = new Float64Array(8); this.ds = 0.3;
    this.pre = new Float32Array(1 << Math.ceil(Math.log2(fs * 2.2))); this.pm = this.pre.length - 1; this.pi = 0; this.tap = [0, 1, 2, 3].map(() => ({ t: 0.05, tt: 0.05, g: 0, tg: 0, x: 1, pan: 0, y: 0, c: 0.3 })); this.wet = 0; this.twet = 0; this.pd = 0.01 * fs; this.tpd = this.pd; this.hp = 0; this.lines = 8;
  }
  set(o) { this.o = o; const fs = this.fs; for (let i = 0; i < 8; i++) this.tg[i] = Math.pow(10, -3 * TIMES[i] / o.t60); this.ds = 1 - Math.exp(-TAU * o.damp / fs); this.twet = o.wet; this.tpd = o.pre * fs; o.taps.forEach((t, i) => { const p = this.tap[i]; if (Math.abs(p.tt - t[0]) > 0.02 && p.g > 1e-4) p.tg = 0; else { p.tt = t[0]; if (p.g <= 1e-4) p.t = t[0]; p.tg = t[1]; } p.pan = t[2]; p.c = 1 - Math.exp(-TAU * (t[3] || 3000) / fs); }); }
  read(d) { const p = this.pi - d, j = Math.floor(p), f = p - j; return this.pre[j & this.pm] * (1 - f) + this.pre[(j + 1) & this.pm] * f; }
  tick(x) {
    this.pi = (this.pi + 1) & this.pm; this.hp += 0.012 * (x - this.hp); this.pre[this.pi] = x - this.hp; const k = 0.0002; this.wet += (this.twet - this.wet) * k; this.pd += (this.tpd - this.pd) * k * 0.3; let l = 0, r = 0;
    for (const t of this.tap) { t.g += (t.tg - t.g) * k; t.t += (t.tt - t.t) * k * 0.05; if (t.g < 1e-5) continue; t.y += t.c * (this.read(t.t * this.fs) - t.y); const y = t.y * t.g; l += y * (1 - t.pan); r += y * (1 + t.pan); }
    if (this.wet < 1e-5) { this.l = l; this.r = r; return; } const inp = this.read(this.pd) * 0.35, n = this.lines, Y = this.y; let s = 0; for (let i = 0; i < n; i++) { const d = this.d[i]; this.g[i] += (this.tg[i] - this.g[i]) * k; d.y += this.ds * (d.b[d.i] - d.y); Y[i] = d.y * this.g[i]; s += Y[i]; } s *= 2 / n;
    for (let i = 0; i < n; i++) { const d = this.d[i]; d.b[d.i] = Y[i] - s + inp * (i & 1 ? 1 : -1) + 1e-20; if (++d.i >= d.b.length) d.i = 0; } this.l = l + this.wet * (Y[0] - Y[2] + Y[4] - Y[6]); this.r = r + this.wet * (Y[1] - Y[3] + Y[5] - Y[7]);
  }
}
/* 总线：去直流 → 轻压缩 → 刺耳频段动态衰减 → 预看限幅。最终采样峰值不超过 ceil */
export class Master {
  constructor(fs, ceil = 0.76) {
    this.fs = fs; this.ceil = ceil; this.dc = [0, 0]; this.env = 0; this.ga = 1; this.h = [new Svf(), new Svf()]; this.h.forEach((s) => s.set(3400 / fs, 0.7)); this.he = 0; this.hg = 0; this.N = Math.round(0.003 * fs); this.buf = [new Float32Array(this.N), new Float32Array(this.N)]; this.i = 0; this.pk = new Float32Array(this.N); this.lg = 1; this.gmin = 1; this.hist = new Float32Array(this.N).fill(1); this.sum = this.N; this.dq = new Int32Array(this.N + 1); this.dv = new Float32Array(this.N + 1); this.qh = 0; this.qt = 0; this.n = 0; this.red = 1;
    this.ca = 1 - Math.exp(-1 / (0.012 * fs)); this.cr = 1 - Math.exp(-1 / (0.28 * fs)); this.hc = 1 - TAU * 22 / fs; this.px = [0, 0]; this.rel = 1 - Math.exp(-1 / (0.09 * fs));
  }
  tick(l, r) {
    if (this.bypass) { this.l = l; this.r = r; return; }
    let a = l - this.px[0] + this.hc * this.dc[0]; this.px[0] = l; this.dc[0] = a; let b = r - this.px[1] + this.hc * this.dc[1]; this.px[1] = r; this.dc[1] = b;
    const e = Math.max(a * a, b * b); this.env += (e > this.env ? this.ca : this.cr) * (e - this.env); const th = 0.045; const g = this.env > th ? Math.pow(this.env / th, -0.21) : 1; a *= g; b *= g; // 约 1.7:1
    const ha = this.h[0].tick(a), hb = this.h[1].tick(b), he = Math.max(ha * ha, hb * hb); this.he += (he > this.he ? this.ca : this.cr) * (he - this.he); const ht = 0.006, cut = this.he > ht ? 1 - Math.pow(this.he / ht, -0.27) : 0; a -= ha * cut; b -= hb * cut;
    // 预看限幅：滑动窗口最小增益，再做同样长度的滑动平均，包络没有拐角
    const N = this.N, p = Math.max(Math.abs(a), Math.abs(b)); this.lg = Math.min(1, this.lg + this.rel * (1 - this.lg)); let w = p > this.ceil ? this.ceil / p : 1; if (w < this.lg) this.lg = w; w = this.lg; const n = this.n; this.n = (n + 1) | 0; const M = N + 1; let qt = this.qt, qh = this.qh; const dv = this.dv; while (qt !== qh) { const j = qt === 0 ? N : qt - 1; if (dv[j] < w) break; qt = j; } dv[qt] = w; this.dq[qt] = n; if (++qt === M) qt = 0; if (this.dq[qh] <= n - N && ++qh === M) qh = 0; this.qt = qt; this.qh = qh; const mn = dv[qh];
    const i = this.i; this.sum += mn - this.hist[i]; this.hist[i] = mn; const lim = Math.min(1, this.sum / N); const oa = this.buf[0][i], ob = this.buf[1][i]; this.buf[0][i] = a; this.buf[1][i] = b; if (++this.i >= N) { this.i = 0; let s = 0; for (let q = 0; q < N; q++) s += this.hist[q]; this.sum = s; } this.l = oa * lim; this.r = ob * lim; this.red = lim;
  }
}
