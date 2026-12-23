/* 风。两层：耳边的气流噪声（随相对风速的平方变强、频率变高，两耳随朝向不同），
   和环境里的风（树林的针叶声、山脊的呼啸、峡谷的低鸣、暴风雪的轰响与雪粒打在头盔上）。 */
import { Svf, OnePole, Wander, bpNorm, clamp, lerp, smooth, TAU, Rng } from './core.js';
const RATE = 64;
class Pink { constructor() { this.a = this.b = this.c = 0; } tick(w) { this.a = 0.997 * this.a + 0.049 * w; this.b = 0.96 * this.b + 0.09 * w; this.c = 0.7 * this.c + 0.2 * w; return this.a + this.b + this.c + w * 0.05; } }
export class Wind {
  constructor(fs, rng) {
    this.fs = fs; this.r = rng; this.k = 0; const F = () => new Svf();
    this.ear = [0, 1].map(() => ({ p1: new OnePole(), p2: new OnePole(), lp: F(), hs: F(), wh: F(), box: F(), t: [28, 8, 2.4, 0.7, 0.22].map((l) => ({ l, w: new Wander(rng) })), ga: 0, da: 0, gh: 0, dh: 0, gw: 0, dw: 0, pk: new Pink(), out: new OnePole(0.2) }));
    this.gt = [0.05, 0.13, 0.31, 0.7].map((f) => ({ f, w: new Wander(rng) })); this.mv = [0.07, 0.11, 0.17, 0.05, 0.09].map((f) => ({ f, w: new Wander(rng) }));
    this.tree = [F(), F()]; this.tree2 = [F(), F()]; this.howl = [0, 1, 2].map(() => ({ s: F(), g: 0, d: 0, n: 1, pan: 0 })); this.moan = [0, 1, 2].map(() => ({ s: F(), g: 0, d: 0, n: 1 })); this.roar = [F(), F()]; this.gT = this.dT = this.gR = this.dR = 0; this.pk = [new Pink(), new Pink()]; this.tick = F(); this.tick.set(5200 / fs, 2.2); this.tk = 0; this.air = [F(), F()]; this.gA = this.dA = 0; this.gust = 1;
  }
  _coef(P) {
    const fs = this.fs, dt = RATE / fs, U = P.airU, fp = P.fp, sm = (o, k, x) => (x - o[k]) / RATE;
    for (let e = 0; e < 2; e++) {
      const o = this.ear[e], side = e ? 1 : -1; let t = 0; const W = [0.45, 0.6, 0.8, 0.75, 0.4]; for (let i = 0; i < 5; i++) t += o.t[i].w.step((U * 0.7 + 0.4) * dt / o.t[i].l) * W[i];
      // 气流擦过耳朵：正迎风两耳相同，侧风时迎风耳小、背风耳大
      const rel = P.airAz * side, shape = 0.78 + 0.3 * Math.sin(Math.abs(rel)) * (rel > 0 ? 0.35 : 1) - 0.22 * (1 - Math.cos(rel)) / 2, u = U * (1 + 0.12 * clamp(t, -2, 2)), a = Math.pow(u / 20, 1.65) * shape * Math.exp(clamp(0.62 * t, -1.6, 0.85));
      // 头盔里：高频被挡住，低频闷响更明显。镜头视角：站在开阔处听到的风，更薄
      const body = a * lerp(0.36, 0.5, fp), hiss = Math.pow(u / 20, 2.2) * shape * lerp(0.13, 0.045, fp) * Math.exp(clamp(0.8 * t, -1.8, 1));
      o.da = sm(o, 'ga', body); o.dh = sm(o, 'gh', hiss); o.dw = sm(o, 'gw', 0.05 * smooth(8, 24, u) * Math.exp(0.8 * t) * lerp(0.5, 1, fp));
      o.lp.set((95 + 19 * u) / fs, 0.6); o.hs.set(clamp(500 + 75 * u, 300, 3200) / fs, 0.75); o.nh = bpNorm(clamp(500 + 75 * u, 300, 3200), 0.75, fs); const fw = 0.2 * Math.max(u, 4) / 0.0062 * (1 + 0.04 * t); o.wh.set(fw / fs, 9); o.nw = bpNorm(fw, 9, fs); o.box.set(205 / fs, 2.2); o.out.set(lerp(15000, 2300, fp) / fs);
    }
    // 环境风：阵风是慢起伏，强弱由风速和阵风系数决定
    let g = 0; for (const o of this.gt) g += o.w.step(o.f * (0.6 + P.amb / 10) * dt) * 0.42; const mv = this.mv.map((o) => o.w.step(o.f * dt * (1 + P.amb / 12))), A = Math.max(0, P.amb) * (1 + (0.25 + P.gust) * g); this.gust = A;
    const calm = smooth(0.3, 3, A), open = 1 - 0.6 * P.trees; // 树林里地面风小，但头顶的树冠在响
    this.dT = sm(this, 'gT', P.trees * Math.pow(A / 9, 1.35) * 0.17 * calm); const ft = 520 + 24 * A + 150 * mv[0]; // 对照 25 m/s 松林录音：500–2000 Hz 平，8 kHz 低 12 dB
    for (let e = 0; e < 2; e++) { this.tree[e].set(clamp(ft * (e ? 1.06 : 0.95), 300, 5000) / fs, 0.5); this.tree2[e].set(clamp(ft * 2.6, 900, 9000) / fs, 0.6); }
    const ridge = clamp(P.r_summit + 0.6 * P.r_cliffs + 0.35 * P.r_glacier + 0.5 * P.high) * open;
    for (let i = 0; i < 3; i++) { const o = this.howl[i], f = [360, 505, 690][i] * (1 + 0.014 * A) * Math.pow(2, 0.35 * mv[i + 1]), q = 13 + 4 * i; o.s.set(f / fs, q); o.n = bpNorm(f, q, fs); o.pan = [-0.5, 0.45, 0.1][i] + 0.3 * mv[(i + 2) % 5]; o.d = sm(o, 'g', ridge * smooth(5, 17, A) * [0.15, 0.13, 0.07][i] * Math.max(0, 0.55 + 0.9 * mv[(i + 3) % 5])); }
    const can = clamp(P.r_canyon + 0.5 * P.wall); for (let i = 0; i < 3; i++) { const o = this.moan[i], f = [78, 131, 197][i] * (1 + 0.05 * mv[i]), q = 6 + 2 * i; o.s.set(f / fs, q); o.n = bpNorm(f, q, fs); o.d = sm(o, 'g', can * smooth(1.5, 10, A) * [0.075, 0.055, 0.03][i] * Math.max(0.1, 0.7 + 0.8 * mv[i + 1])); }
    this.tonal = ridge * smooth(5, 17, A) > 0 || can * smooth(1.5, 10, A) > 0 || this.howl.some((o) => o.g > 1e-6) || this.moan.some((o) => o.g > 1e-6);
    this.dR = sm(this, 'gR', open * Math.pow(A / 17, 1.8) * lerp(0.27, 0.22, fp)); for (let e = 0; e < 2; e++) this.roar[e].set((300 + 34 * A + 60 * mv[e]) / fs, 0.6);
    this.dA = sm(this, 'gA', 0.0035 + 0.007 * smooth(0, 6, A)); for (let e = 0; e < 2; e++) this.air[e].set((420 + 90 * mv[e]) / fs, 0.5);
    const S = P.snowfall, rel = Math.max(U, A); this.tp = S * (3 + 34 * smooth(3, 22, rel)) * (0.4 + 0.6 * Math.max(0, 1 + g)) / fs * lerp(0.55, 1.4, fp); this.tg = 0.055 * smooth(0, 14, rel) + 0.012; this.sg = 0.05 * S * smooth(6, 20, rel);
    this.ht = lerp(1, 0.36, fp); // 头盔对环境风的整体隔音
  }
  render(P, L, R, n0, n) {
    const r = this.r;
    for (let i = n0; i < n0 + n; i++) {
      if (this.k === 0) this._coef(P); this.k = (this.k + 1) % RATE; const cm = r.n() * 1.732; let ol = 0, or = 0, hl = 0, hr = 0;
      this.gT += this.dT; this.gR += this.dR; this.gA += this.dA; const w0 = r.n() * 1.732, w1 = r.n() * 1.732, p0 = this.pk[0].tick(w0), p1 = this.pk[1].tick(w1);
      for (let e = 0; e < 2; e++) {
        const o = this.ear[e], w = r.n() * 1.732, x = 0.5 * cm + 0.866 * w; o.ga += o.da; o.gh += o.dh; o.gw += o.dw; o.lp.tick(o.pk.tick(x)); const bx = o.box.tick(o.lp.lp);
        let y = o.lp.lp * o.ga * 1.9 + bx * o.ga * 1.1 * P.fp; y += o.hs.tick(x) * o.nh * o.gh + o.wh.tick(w) * o.nw * o.gw * 0.6; y = o.out.tick(y);
        const pk = e ? p1 : p0, ww = e ? w1 : w0; this.roar[e].tick(pk); this.air[e].tick(pk);
        let a = this.roar[e].lp * this.gR * 1.5 + this.air[e].lp * this.gA; if (this.gT > 1e-5) a += (this.tree[e].tick(ww) * 4.6 + this.tree2[e].tick(ww) * 0.55) * this.gT; a += ww * this.sg * 0.12; if (e) { hr = a; or = y; } else { hl = a; ol = y; }
      }
      if (this.tonal) { const wx = r.n() * 1.732; for (const o of this.howl) { o.g += o.d; if (o.g > 1e-6) { const y = o.s.tick(wx) * o.n * o.g; hl += y * (1 - o.pan); hr += y * (1 + o.pan); } } for (const o of this.moan) { o.g += o.d; if (o.g > 1e-6) { const y = o.s.tick(wx) * o.n * o.g; hl += y; hr += y; } } }
      const u = r.u(); let tk = 0; if (u < this.tp) { tk = (0.35 - Math.log(r.u() + 1e-6) * 0.5) * this.tg * 9; this.tkp = r.n(); } const ty = this.tick.tick(tk); hl = hl * this.ht + ty * (1 - (this.tkp || 0) * 0.8); hr = hr * this.ht + ty * (1 + (this.tkp || 0) * 0.8);
      L[i] += ol + hl; R[i] += or + hr;
    }
  }
}
