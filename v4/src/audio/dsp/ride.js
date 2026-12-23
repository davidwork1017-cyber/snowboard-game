/* 板和雪的声音。
   做法：十个倍频程左右的频带，每带的激励 = 连续噪声 + 稀疏的碎裂脉冲（雪粒、冰屑断开），
   再乘上随“滑过的距离”起伏的雪面粗糙度。能量由速度、横滑速度、载荷、刃角决定，
   三种接触方式（平底、走刃、搓雪）和八种雪面按功率叠加，所以任何参数变化都是连续的，也没有循环。 */
import { Svf, Wander, bpNorm, clamp, lerp, smooth, db, TAU } from './core.js';
import { SURF } from './params.js';

export const BANDS = [90, 170, 310, 560, 950, 1600, 2600, 4200, 6600, 10000];
const NB = BANDS.length, Q = 1.15;
/* 每种雪面：glide 平底、cut 走刃、skid 搓雪 的频带形状（dB）；l 三者的整体响度（dB）；
   q 碎裂脉冲占的能量，d 1 kHz 附近每秒碎裂数（10 m/s 时）；rough 粗糙度起伏；chat 刃跳动的深度；body 板体共振；fx 金属刃共振 */
const M = {
  groomed: { l: [-8, -4, 0], q: 0.5, d: 420, rough: 0.44, chat: 0.75, body: 1, fx: 0.05,
    glide: [-2, 0, -3, -6, -3, 0, 0, -3, -7, -12], cut: [0, 4, 4, 1, -2, -2, -1, -3, -7, -12], skid: [-9, -5, -2, 0, 1, 2, 2, 1, -2, -7] },
  windpack: { l: [-8, -4, -1], q: 0.55, d: 300, rough: 0.62, chat: 0.5, body: 0.9, fx: 0.02,
    glide: [1, 3, 1, -3, -3, -3, -4, -8, -13, -18], cut: [1, 5, 5, 3, 0, -4, -7, -10, -13, -17], skid: [-7, -3, 0, 1, 1, 1, 0, -2, -6, -11] },
  crust: { l: [-11, -8, -4], q: 0.86, d: 75, rough: 1.0, chat: 0.2, body: 0.8, fx: 0.02,
    glide: [0, 2, 3, 3, 2, 0, -2, -4, -8, -13], cut: [-1, 3, 5, 5, 3, 1, -1, -3, -7, -12], skid: [-4, 0, 3, 4, 4, 3, 1, -1, -5, -10] },
  powder: { l: [-9, -7, -5], q: 0.22, d: 1500, rough: 0.5, chat: 0, body: 0.18, fx: 0,
    glide: [3, 5, 4, 1, -3, -7, -11, -14, -18, -23], cut: [3, 5, 5, 2, -2, -6, -9, -12, -16, -21], skid: [1, 4, 5, 4, 1, -2, -5, -8, -12, -17] },
  ice: { l: [-14, -8, -4], q: 0.45, d: 650, rough: 0.32, chat: 0.95, body: 0.75, fx: 1,
    glide: [-2, 0, -2, -5, -6, -6, -6, -6, -9, -14], cut: [-5, -1, 0, -1, -2, -1, 1, 1, -2, -7], skid: [-13, -9, -6, -4, -2, 0, 2, 2, -1, -6] },
  lake: { l: [-15, -9, -6], q: 0.4, d: 500, rough: 0.25, chat: 0.8, body: 1.1, fx: 0.8,
    glide: [3, 4, 2, -2, -5, -8, -10, -12, -15, -20], cut: [-3, 1, 1, -1, -2, -2, -1, -1, -4, -9], skid: [-10, -6, -4, -3, -1, 0, 1, 1, -3, -8] },
  rock: { l: [-9, -8, -7], q: 0.8, d: 190, rough: 1.1, chat: 0.3, body: 1.5, fx: 0.9,
    glide: [0, 2, 3, 3, 3, 3, 2, 0, -4, -9], cut: [-2, 0, 2, 3, 3, 3, 2, 1, -3, -8], skid: [-2, 0, 2, 3, 3, 3, 3, 1, -3, -8] },
  wood: { l: [-5, -4, -2], q: 0.3, d: 500, rough: 0.3, chat: 0.15, body: 2, fx: 0.15,
    glide: [2, 5, 5, 2, -2, -6, -9, -12, -17, -23], cut: [1, 4, 5, 3, 0, -4, -7, -10, -15, -21], skid: [0, 3, 4, 3, 1, -2, -5, -8, -12, -18] },
};
const pw = (d) => Math.pow(10, d / 10);
const T = SURF.map((s) => { const m = M[s]; return { ...m, G: m.glide.map((x) => pw(x + m.l[0])), C: m.cut.map((x) => pw(x + m.l[1])), S: m.skid.map((x) => pw(x + m.l[2])) }; });
const BODY = [[64, 7], [113, 8], [176, 9], [268, 10], [402, 11], [575, 12], [835, 13]]; // 板体弯曲、扭转模态：频率、Q
const EDGE = [[2130, 13], [3080, 16], [4290, 18], [5870, 20]]; // 钢边在硬冰上的共振
const RATE = 32; // 每 32 个采样更新一次系数

export class Ride {
  constructor(fs, rng) {
    this.fs = fs; this.r = rng; this.n = BANDS.map((f) => bpNorm(f, Q, fs));
    this.a1 = new Float64Array(NB); this.a2 = new Float64Array(NB); this.a3 = new Float64Array(NB); this.zs = new Float64Array(NB * 4); this.sw = new Float64Array(T.length); BANDS.forEach((f, b) => { const s = new Svf(); s.set(f / fs, Q); this.a1[b] = s.a1; this.a2[b] = s.a2; this.a3[b] = s.a3; this.n[b] *= s.k; });
    this.g = new Float32Array(NB); this.dg = new Float32Array(NB); this.p = new Float32Array(NB); this.kn = new Float32Array(NB); this.ki = new Float32Array(NB);
    this.w = [0.035, 0.11, 0.4, 1.4, 5].map((l) => ({ l, w: new Wander(rng) })); this.wl = new Wander(rng); this.pt1 = new Wander(rng); this.pt2 = new Wander(rng); this.patch = 0; this.wb = [0, 1, 2].map(() => new Wander(rng));
    this.body = BODY.map(([f, q]) => { const s = new Svf(); s.set(f / fs, q); return { s, f, q, n: bpNorm(f, q, fs) }; }); this.gb = this.db = 0;
    this.edge = EDGE.map(([f, q]) => { const s = new Svf(); s.set(f / fs, q); return { s, f, q, n: bpNorm(f, q, fs) }; }); this.ge = this.de = 0;
    this.ph = 0; this.cj = 1; this.chatA = 0; this.k = 0; this.mod = 1; this.dmod = 0; this.pan = 0; this.lag = 0; this.hum = 0; this.hp = 0; this.gh = 0; this.tail = 0; this.crk = 0;
  }
  _coef(P) { // 每 32 采样：由物理量求各频带功率
    const fs = this.fs, dt = RATE / fs, v = P.v, ath = Math.abs(P.edge), sv = P.slipV, on = P.ground, N = clamp(P.load, 0, 4.5), Np = Math.pow(N, 0.7), flat = 1 - smooth(0.05, 0.45, ath), heel = clamp(-P.side);
    const carve = P.carve, vk = Math.max(0, v), skf = smooth(0.05, 1.2, sv);
    // 三种接触方式的幅度；都随速度单调上升
    const aG = Math.pow(vk / 10, 0.98) * smooth(0.05, 0.9, vk) * (0.35 + 0.65 * flat) * Math.pow(N, 0.4) * (1 - 0.45 * skf), aC = Math.pow(vk / 12, 0.9) * smooth(0.04, 0.35, ath) * (0.3 + 0.7 * carve) * Np * (0.75 + 0.45 * Math.sin(Math.min(1.4, ath))), aS = Math.pow(sv / 5, 0.8) * smooth(0.02, 0.5, sv) * Math.pow(N, 0.55) * (0.7 + 0.5 * smooth(0, 0.5, ath));
    const sw = this.sw; sw[0] = P.s_groomed; sw[1] = P.s_windpack; sw[2] = P.s_crust; sw[3] = P.s_powder; sw[4] = P.s_ice; sw[5] = P.s_lake; sw[6] = P.s_rock; sw[7] = P.s_wood;
    const pG = aG * aG, pC = aC * aC, pS = aS * aS; let q = 0, d = 0, rough = 0, chat = 0, body = 0, fx = 0, tot = 0; const p = this.p; p.fill(0);
    for (let i = 0; i < T.length; i++) {
      const w = sw[i]; if (w < 1e-4) continue; const m = T[i]; tot += w; q += w * m.q; d += w * Math.log(m.d); rough += w * m.rough; chat += w * m.chat; body += w * m.body; fx += w * m.fx;
      for (let b = 0; b < NB; b++) p[b] += w * (m.G[b] * pG + m.C[b] * pC + m.S[b] * pS);
    }
    const it = 1 / Math.max(tot, 1e-3); q *= it; d = Math.exp(d * it); rough *= it; chat *= it; body *= it; fx *= it;
    const lowIn = Math.sqrt(p[1] + p[2] + p[3]);
    // 雪面硬度：硬 → 高频多；松雪盖住 → 高频被吃掉；冷雪更脆
    const bright = (P.hard - 0.5) * 7 - 14 * smooth(0.02, 0.35, P.depth) * (P.s_powder < 0.5 ? 1 : 0.35) + 2 * smooth(-4, -16, P.temp) + 4.5 * (Math.min(v, 28) / 28 - 0.35) - 1.5 * heel + 4.5 * this.patch;
    // 搓雪扬起的雪粒落回雪面，比动作慢半拍
    this.lag += (P.spray * on - this.lag) * (1 - Math.exp(-dt / (P.spray > this.lag ? 0.12 : 0.45))); const sp = 0.05 * Math.pow(Math.min(this.lag, 40) / 12, 0.8);
    // 粗糙度：随距离扫过的多尺度起伏
    let m = 0, W = [0.5, 0.6, 0.7, 0.75, 0.6]; for (let i = 0; i < 5; i++) { const o = this.w[i], rate = v * dt / o.l; m += o.w.step(rate) * W[i] * (rate > 1 ? 1 / rate : 1); }
    // 更大尺度的雪况变化：几米到十几米一块，松一点、硬一点，响度和明暗都跟着变
    const pA = this.pt1.step(v * dt / 7), pB = this.pt2.step(v * dt / 2.6); this.patch = 0.62 * pA + 0.4 * pB; m += (0.75 * pA + 0.5 * pB) * 0.8 / Math.max(0.4, rough);
    // 刃跳动：硬雪上搓雪时板刃一下一下咬雪。间距约 9 cm（冰上更密），后刃更明显
    const hz = clamp((sv * 0.75 + 0.2 * v * skf) / lerp(0.13, 0.085, fx), 0, 80) * (1 - 0.15 * heel); this.ph += hz * dt * this.cj; if (this.ph >= 1) { this.ph -= 1; this.cj = this.r.range(0.86, 1.17); this.cA = this.r.range(0.65, 1.3); }
    const ca = chat * skf * smooth(3.5, 11, hz) * smooth(0.25, 1.1, N) * (0.75 + 0.55 * heel) * (0.55 + 0.45 * this.wl.step(dt * 2.2)), saw = Math.exp(-3.2 * this.ph) * 2.1 - 0.62;
    const md = Math.exp(clamp(rough * m, -2.4, 1.5)) * Math.max(0.06, 1 + clamp(ca, 0, 1) * saw * (this.cA || 1)); this.dmod = (md - this.mod) / RATE;
    let act = 0; const sl = [this.wb[0].step(dt * 1.7), this.wb[1].step(dt * 2.6), this.wb[2].step(dt * 3.9)];
    for (let b = 0; b < NB; b++) {
      const t = (b - 3) / 6; let g = Math.sqrt(p[b]) * Math.exp(0.115 * bright * Math.max(0, t)) * on; if (b > 5) g = Math.sqrt(g * g + sp * sp * (b === 8 ? 1 : 0.55)); g *= 1 + 0.16 * sl[b < 4 ? 0 : b < 7 ? 1 : 2];
      this.dg[b] = (g * this.n[b] - this.g[b]) / RATE; act += g;
      // 碎裂密度随频率和速度上升；稀疏脉冲的方差与连续噪声对齐
      const den = d * Math.pow(BANDS[b] / 1000, 0.75) * (0.25 + 0.75 * Math.min(vk + sv, 30) / 10), pr = Math.min(0.5, den / fs); this.p[b] = pr; this.kn[b] = Math.sqrt(3 * (1 - q)); this.ki[b] = Math.sqrt(q / pr) * 0.5; // 0.5：指数分布平方后的均值归一
    }
    this.db = (body * on * (0.42 * lowIn + 0.05 * smooth(1, 12, v)) * (0.5 + 0.5 * flat) - this.gb) / RATE; for (let i = 0; i < this.body.length; i++) { const o = this.body[i]; o.s.set(o.f * (1 + 0.1 * ath + 0.03 * sl[i % 3]) / fs, o.q * lerp(1, 0.45, smooth(0.02, 0.3, P.depth))); }
    const eg = fx * on * (0.95 * aS + 0.3 * aC) * smooth(0.03, 0.4, ath + 0.3 * skf); this.de = (eg - this.ge) / RATE; if (eg > 1e-4 || this.ge > 1e-4) for (let i = 0; i < 4; i++) { const o = this.edge[i]; o.s.set(o.f * (1 + 0.10 * (ath - 0.5) + 0.035 * sl[i % 3] + 0.05 * (N - 1) * 0.4) / fs, o.q); }
    // 压雪纹：横着切过 2.2 cm 间距的纹路时有一点低鸣
    this.hz = P.cross / 0.022; this.dh = (0.10 * P.s_groomed * on * flat * smooth(0.02, 0, P.depth - 0.02) * smooth(60, 160, this.hz) * smooth(900, 420, this.hz) * Math.min(1, v / 10) - this.gh) / RATE;
    this.pt = clamp(P.pan, -0.8, 0.8); this.act = act + eg + this.ge + this.gb; this.wid = lerp(0.55, 0.38, P.fp);
  }
  render(P, L, R, n0, n) {
    const fs = this.fs, { g: G, dg, kn, ki, p, a1, a2, a3, zs, r } = this, S1 = 1 / 32768; let rs = r.s; // 随机数内联：每次取 32 位，拆成两个 16 位噪声
    for (let i = n0; i < n0 + n; i++) {
      if (this.k === 0) { r.s = rs; this._coef(P); rs = r.s; } this.k = (this.k + 1) % RATE; this.mod += this.dmod; this.gb += this.db; this.ge += this.de; this.gh += this.dh;
      if (this.act < 1e-5 && this.tail < 1e-6) { for (let b = 0; b < NB; b++) G[b] += dg[b]; continue; }
      let l = 0, rr = 0, low = 0, hi = 0; const mod = this.mod, half = 0.5 + 0.5 * mod, wid = this.wid;
      for (let b = 0; b < NB; b++) {
        const g = (G[b] += dg[b]); rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; let xl = ((rs & 65535) * S1 - 1) * kn[b], xr = xl * 0.45 + ((rs >>> 16) * S1 - 1) * kn[b] * 0.893;
        rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; const u = (rs >>> 0) * 2.3283064365386963e-10;
        if (u < p[b]) { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; const a = -Math.log(((rs >>> 0) + 1) * 2.3283064e-10) * ki[b] * 1.414 * (u < p[b] * 0.5 ? 1 : -1); rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; const pn = ((rs & 65535) * S1 - 1) * wid * 1.6; xl += a * (1 - pn); xr += a * (1 + pn); }
        const m = b < 2 ? half : mod; xl *= m; xr *= m; if (b < 4) low += xl; else if (b < 8) hi += xl;
        const z = b * 4, A1 = a1[b], A2 = a2[b], A3 = a3[b]; let ic = zs[z], id = zs[z + 1], v3 = xl - id, v1 = A1 * ic + A2 * v3, v2 = id + A2 * ic + A3 * v3; zs[z] = 2 * v1 - ic; zs[z + 1] = 2 * v2 - id; l += v1 * g;
        ic = zs[z + 2]; id = zs[z + 3]; v3 = xr - id; v1 = A1 * ic + A2 * v3; v2 = id + A2 * ic + A3 * v3; zs[z + 2] = 2 * v1 - ic; zs[z + 3] = 2 * v2 - id; rr += v1 * g;
      }
      let bd = 0; if (this.gb > 1e-6) { for (let j = 0; j < 7; j++) { const o = this.body[j]; bd += o.s.tick(low * 0.5) * o.n * (j < 3 ? 1 : 0.62); } bd *= this.gb * 0.42; }
      if (this.ge > 1e-5) { let ed = 0; for (let j = 0; j < 4; j++) { const o = this.edge[j]; ed += o.s.tick(hi * 0.5) * o.n * (j === 0 ? 0.8 : j === 3 ? 0.55 : 1); } bd += ed * this.ge * 0.3; }
      if (this.gh > 1e-6) { this.hp += this.hz / fs * TAU * (1 + 0.02 * mod); if (this.hp > TAU) this.hp -= TAU; bd += (Math.sin(this.hp) + 0.4 * Math.sin(2 * this.hp + 1)) * this.gh * mod; }
      this.pan += (this.pt - this.pan) * 0.0008; const pl = 1 - Math.max(0, this.pan) * 0.55, pr = 1 + Math.min(0, this.pan) * 0.55; l = (l + bd) * pl; rr = (rr + bd) * pr; this.tail = this.tail * 0.999 + Math.abs(l) * 0.001;
      L[i] += l; R[i] += rr;
    }
    r.s = rs;
  }
}
